<?php
declare(strict_types=1);

namespace Itams\Repositories;

/** email_logs: one row per intended email, from queued through accepted/failed/uncertain. */
final class EmailLogRepository extends PdoRepository
{
    /** @param array<string,mixed> $row @throws \PDOException on duplicate idempotency key */
    public function insertQueued(array $row): int
    {
        $this->run(
            'INSERT INTO email_logs (employee_id, recipient_email, recipient_name, email_type, template, template_data, subject, provider, delivery_mode, status, idempotency_key, attempts, queued_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)',
            [
                $row['employee_id'], $row['recipient_email'], $row['recipient_name'], $row['email_type'], $row['template'],
                $row['template_data'], $row['subject'], 'brevo', $row['delivery_mode'], 'queued', $row['idempotency_key'],
                $row['queued_at'], $row['queued_at'], $row['queued_at'],
            ]
        );
        return (int) $this->pdo->lastInsertId();
    }

    /** @return array<string,mixed>|null */
    public function find(int $id): ?array
    {
        return $this->one('SELECT * FROM email_logs WHERE id = ?', [$id]);
    }

    /** @return array<string,mixed>|null */
    public function findByIdempotencyKey(string $key): ?array
    {
        return $this->one('SELECT * FROM email_logs WHERE idempotency_key = ?', [$key]);
    }

    /** Marks the attempt as started BEFORE any provider call, so a crash is recoverable as "uncertain", never resent blindly. */
    public function markProcessing(int $id, string $at): bool
    {
        return $this->run(
            "UPDATE email_logs SET status = 'processing', processing_at = ?, attempts = attempts + 1, updated_at = ? WHERE id = ? AND status IN ('queued','retrying')",
            [$at, $at, $id]
        ) === 1;
    }

    public function markAccepted(int $id, string $status, ?string $providerMessageId, string $at): void
    {
        $this->run(
            "UPDATE email_logs SET status = ?, provider_message_id = ?, accepted_at = ?, error_code = NULL, error_message = NULL, updated_at = ? WHERE id = ?",
            [$status, $providerMessageId, $at, $at, $id]
        );
    }

    public function markRetrying(int $id, string $errorCode, string $errorMessage, string $at): void
    {
        $this->run(
            "UPDATE email_logs SET status = 'retrying', error_code = ?, error_message = ?, updated_at = ? WHERE id = ?",
            [$errorCode, self::clip($errorMessage), $at, $id]
        );
    }

    public function markFailed(int $id, string $errorCode, string $errorMessage, string $at): void
    {
        $this->run(
            "UPDATE email_logs SET status = 'failed', error_code = ?, error_message = ?, failed_at = ?, updated_at = ? WHERE id = ?",
            [$errorCode, self::clip($errorMessage), $at, $at, $id]
        );
    }

    public function markUncertain(int $id, string $errorCode, string $errorMessage, string $at): void
    {
        $this->run(
            "UPDATE email_logs SET status = 'uncertain', error_code = ?, error_message = ?, updated_at = ? WHERE id = ?",
            [$errorCode, self::clip($errorMessage), $at, $id]
        );
    }

    /**
     * Records a directly-sent transactional email (e.g. a password reset) WITHOUT storing its body or template data,
     * so one-time tokens never land in email_logs.
     * @param array{employee_id:?string,recipient_email:string,recipient_name:?string,email_type:string,template:string,subject:string,delivery_mode:string,status:string,provider_message_id:?string,error_code:?string,error_message:?string,idempotency_key:string,now:string} $r
     */
    public function recordDirect(array $r): int
    {
        $accepted = in_array($r['status'], ['accepted', 'sandbox'], true);
        $this->run(
            'INSERT INTO email_logs (employee_id, recipient_email, recipient_name, email_type, template, template_data, subject, provider, provider_message_id, delivery_mode, status, idempotency_key, attempts, queued_at, processing_at, accepted_at, failed_at, error_code, error_message, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $r['employee_id'], $r['recipient_email'], $r['recipient_name'], $r['email_type'], $r['template'], $r['subject'], 'brevo',
                $r['provider_message_id'], $r['delivery_mode'], $r['status'], $r['idempotency_key'],
                $r['now'], $r['now'], $accepted ? $r['now'] : null, $accepted ? null : $r['now'],
                $r['error_code'], self::clip((string) ($r['error_message'] ?? '')), $r['now'], $r['now'],
            ]
        );
        return (int) $this->pdo->lastInsertId();
    }

    /** Deletes finished history older than the cutoff (UTC). Active and uncertain rows are kept for reconciliation. */
    public function pruneTerminalBefore(string $cutoffUtc): int
    {
        return $this->run(
            "DELETE FROM email_logs WHERE status IN ('accepted','sandbox','failed') AND updated_at < ?",
            [$cutoffUtc]
        );
    }

    private static function clip(string $message): string
    {
        $message = trim(preg_replace('/\s+/', ' ', $message) ?? '');
        return mb_substr($message, 0, 500);
    }
}
