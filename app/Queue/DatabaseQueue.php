<?php
declare(strict_types=1);

namespace Itams\Queue;

use Itams\Contracts\JobDispatcherInterface;
use Itams\Repositories\PdoRepository;
use JsonException;
use PDO;
use PDOException;

/**
 * MySQL-backed job queue (portable to SQLite for tests).
 * Claiming uses one short transaction with SELECT ... FOR UPDATE SKIP LOCKED on MySQL, and a conditional
 * UPDATE as the final arbiter, so two workers can never own the same job.
 */
final class DatabaseQueue extends PdoRepository implements JobDispatcherInterface
{
    public function __construct(PDO $pdo, private readonly QueueSettings $settings)
    {
        parent::__construct($pdo);
    }

    /** @param array<string,mixed> $payload @throws JsonException */
    public function enqueue(string $queue, string $jobType, array $payload, ?string $dedupeKey, string $nowUtc, ?int $maxAttempts = null): int
    {
        $json = json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        $this->run(
            "INSERT INTO jobs (queue, job_type, payload, status, attempts, max_attempts, available_at, dedupe_key, created_at, updated_at)
             VALUES (?, ?, ?, 'pending', 0, ?, ?, ?, ?, ?)",
            [$queue, $jobType, $json, $maxAttempts ?? $this->settings->maxAttempts, $nowUtc, $dedupeKey, $nowUtc, $nowUtc]
        );
        return (int) $this->pdo->lastInsertId();
    }

    /**
     * Atomically reserve the next available job.
     * @return array{id:int,queue:string,job_type:string,payload:array<string,mixed>,payload_json:string,attempts:int,max_attempts:int,reservation_token:string}|null
     */
    public function claim(string $queue, string $workerId, string $token, string $nowUtc): ?array
    {
        $mysql = $this->pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
        $this->pdo->beginTransaction();
        try {
            $sql = "SELECT id, queue, job_type, payload, attempts, max_attempts FROM jobs
                    WHERE queue = ? AND status = 'pending' AND available_at <= ?
                    ORDER BY available_at ASC, id ASC LIMIT 1" . ($mysql ? ' FOR UPDATE SKIP LOCKED' : '');
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute([$queue, $nowUtc]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!is_array($row)) {
                $this->pdo->commit();
                return null;
            }
            $updated = $this->run(
                "UPDATE jobs SET status = 'reserved', reserved_at = ?, reserved_by = ?, reservation_token = ?, attempts = attempts + 1, updated_at = ?
                 WHERE id = ? AND status = 'pending'",
                [$nowUtc, $workerId, $token, $nowUtc, (int) $row['id']]
            );
            if ($updated !== 1) {
                $this->pdo->rollBack();
                return null;
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        $payloadJson = (string) $row['payload'];
        $payload = json_decode($payloadJson, true);
        return [
            'id' => (int) $row['id'],
            'queue' => (string) $row['queue'],
            'job_type' => (string) $row['job_type'],
            'payload' => is_array($payload) ? $payload : [],
            'payload_json' => $payloadJson,
            'attempts' => (int) $row['attempts'] + 1,
            'max_attempts' => max(1, (int) $row['max_attempts']),
            'reservation_token' => $token,
        ];
    }

    /** Deletes a finished job. Guarded by the reservation token. */
    public function complete(int $id, string $token): bool
    {
        return $this->run(
            "DELETE FROM jobs WHERE id = ? AND reservation_token = ? AND status = 'reserved'",
            [$id, $token]
        ) === 1;
    }

    /** Returns a retryable job to pending with a future availability time. Guarded by the reservation token. */
    public function release(int $id, string $token, string $availableAtUtc, string $nowUtc): bool
    {
        return $this->run(
            "UPDATE jobs SET status = 'pending', available_at = ?, reserved_at = NULL, reserved_by = NULL, reservation_token = NULL, updated_at = ?
             WHERE id = ? AND reservation_token = ? AND status = 'reserved'",
            [$availableAtUtc, $nowUtc, $id, $token]
        ) === 1;
    }

    /**
     * Returns a job whose handler is temporarily paused (e.g. email disabled) to pending WITHOUT consuming an attempt.
     * Guarded by the reservation token.
     */
    public function releasePaused(int $id, string $token, string $availableAtUtc, string $nowUtc): bool
    {
        return $this->run(
            "UPDATE jobs SET status = 'pending', available_at = ?, reserved_at = NULL, reserved_by = NULL, reservation_token = NULL,
                    attempts = CASE WHEN attempts > 0 THEN attempts - 1 ELSE 0 END, updated_at = ?
             WHERE id = ? AND reservation_token = ? AND status = 'reserved'",
            [$availableAtUtc, $nowUtc, $id, $token]
        ) === 1;
    }

    /**
     * Moves a job to failed_jobs and deletes it from jobs, in one transaction. Guarded by the reservation token.
     * @param array{id:int,queue:string,job_type:string,payload_json:string,attempts:int} $job
     */
    public function fail(array $job, string $token, string $errorCode, string $errorMessage, string $nowUtc): bool
    {
        $id = (int) $job['id'];
        $this->pdo->beginTransaction();
        try {
            $owned = (int) $this->scalar(
                "SELECT COUNT(*) FROM jobs WHERE id = ? AND reservation_token = ? AND status = 'reserved'",
                [$id, $token]
            );
            if ($owned !== 1) {
                $this->pdo->rollBack();
                return false;
            }
            $this->run(
                'INSERT INTO failed_jobs (original_job_id, queue, job_type, payload, attempts, error_code, error_message, failed_at, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $id, (string) $job['queue'], (string) $job['job_type'], (string) $job['payload_json'],
                    (int) $job['attempts'], mb_substr($errorCode, 0, 60), self::clip($errorMessage), $nowUtc, $nowUtc,
                ]
            );
            $deleted = $this->run('DELETE FROM jobs WHERE id = ? AND reservation_token = ?', [$id, $token]);
            if ($deleted !== 1) {
                $this->pdo->rollBack();
                return false;
            }
            $this->pdo->commit();
            return true;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Reservations older than the retry window. The caller decides per job type whether it is safe to retry.
     * @return list<array<string,mixed>>
     */
    public function stale(string $queue, string $cutoffUtc): array
    {
        return $this->query(
            "SELECT id, queue, job_type, payload, attempts, max_attempts, reservation_token, reserved_at, reserved_by
             FROM jobs WHERE queue = ? AND status = 'reserved' AND reserved_at IS NOT NULL AND reserved_at <= ?
             ORDER BY reserved_at ASC, id ASC",
            [$queue, $cutoffUtc]
        );
    }

    public function countPending(string $queue): int
    {
        return (int) $this->scalar("SELECT COUNT(*) FROM jobs WHERE queue = ? AND status = 'pending'", [$queue]);
    }

    private static function clip(string $message): string
    {
        $message = trim(preg_replace('/\s+/', ' ', $message) ?? '');
        return mb_substr($message, 0, 500);
    }
}
