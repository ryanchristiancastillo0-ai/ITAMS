<?php
declare(strict_types=1);

namespace Itams\Queue;

use DateTimeZone;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\JobDispatcherInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Jobs\SendEmailJob;
use Itams\Jobs\SendPushNotificationJob;
use Itams\Repositories\EmailLogRepository;
use Itams\Repositories\PushDeliveryRepository;
use Throwable;

/**
 * Executes newly dispatched jobs during the current PHP request (after the outermost transaction commits).
 * Used on shared hosting where a background worker cannot run. It never scans the jobs table.
 */
final class SyncJobDispatcher implements JobDispatcherInterface
{
    private const MAX_JOBS_PER_REQUEST = 25;
    private const MAX_RUNTIME_SECONDS = 20;

    /** @var list<array{id:int,queue:string,job_type:string,payload:array<string,mixed>,payload_json:string,attempts:int,max_attempts:int}> */
    private array $pending = [];
    private bool $flushRegistered = false;

    public function __construct(
        private readonly TransactionManagerInterface $tx,
        private readonly ClockInterface $clock,
        private readonly QueueSettings $settings,
        private readonly SendEmailJob $emailJob,
        private readonly SendPushNotificationJob $pushJob,
        private readonly EmailLogRepository $emailLogs,
        private readonly PushDeliveryRepository $pushDeliveries,
    ) {
    }

    /** @param array<string,mixed> $payload */
    public function enqueue(
        string $queue,
        string $jobType,
        array $payload,
        ?string $dedupeKey,
        string $nowUtc,
        ?int $maxAttempts = null,
    ): int {
        $this->pending[] = [
            'id' => 0,
            'queue' => $queue,
            'job_type' => $jobType,
            'payload' => $payload,
            'payload_json' => json_encode($payload, JSON_UNESCAPED_UNICODE) ?: '{}',
            'attempts' => 1,
            'max_attempts' => 1, // sync mode: single bounded attempt, no background retry loop
        ];

        if (!$this->flushRegistered) {
            $this->flushRegistered = true;
            $this->tx->afterCommit(function (): void {
                $this->flush();
            });
        }

        return 0;
    }

    private function flush(): void
    {
        $jobs = $this->pending;
        $this->pending = [];
        $this->flushRegistered = false;

        $started = microtime(true);
        $processed = 0;
        foreach ($jobs as $job) {
            $processed++;
            $elapsed = microtime(true) - $started;
            if ($processed > self::MAX_JOBS_PER_REQUEST || $elapsed > self::MAX_RUNTIME_SECONDS) {
                $this->markFailure($job, 'sync_budget_exceeded', 'The notification was not processed because the request execution budget was exhausted.', $this->nowUtc());
                continue;
            }
            $this->runSafely($job);
        }
    }

    /** @param array<string,mixed> $job */
    private function runSafely(array $job): void
    {
        $type = (string) ($job['job_type'] ?? '');
        $handler = $this->handlerFor($type);
        $nowUtc = $this->nowUtc();

        if ($handler === null) {
            $this->markFailure($job, 'unsupported_job_type', 'No synchronous handler is registered for this job type.', $nowUtc);
            return;
        }

        if (method_exists($handler, 'isEnabled') && !$handler->isEnabled()) {
            $this->markFailure($job, 'handler_disabled', 'The notification channel is disabled, so the job was not processed.', $nowUtc);
            return;
        }

        try {
            $result = $handler->handle($job, $nowUtc);
            if (!$result instanceof JobResult) {
                $this->markFailure($job, 'invalid_handler_result', 'The job handler returned an invalid result.', $this->nowUtc());
                return;
            }
            $this->settle($job, $result);
        } catch (Throwable $e) {
            error_log('[sync_queue] job ' . $type . ' failed: ' . get_class($e) . ': ' . $e->getMessage());
            $this->markFailure($job, 'sync_execution_error', 'The notification could not be processed during this request.', $this->nowUtc());
        }
    }

    /** @param array<string,mixed> $job */
    private function settle(array $job, JobResult $result): void
    {
        // Handlers already updated the underlying email_log/push_delivery record.
        // In sync mode there is no background retry: convert any retry request into a terminal failure.
        if ($result->outcome === JobResult::RETRY) {
            $this->markFailure(
                $job,
                $result->errorCode !== '' ? $result->errorCode : 'sync_retry_unavailable',
                $result->errorMessage !== '' ? $result->errorMessage : 'The notification could not be sent now and background retry is unavailable in sync mode.',
                $this->nowUtc(),
            );
        }
        // OK / FAIL / UNCERTAIN are already recorded by the handler.
    }

    /** @param array<string,mixed> $job */
    private function markFailure(array $job, string $errorCode, string $message, string $nowUtc): void
    {
        $type = (string) ($job['job_type'] ?? '');
        $payload = is_array($job['payload'] ?? null) ? $job['payload'] : [];

        try {
            if ($type === SendEmailJob::TYPE) {
                $id = $this->positiveInt($payload['email_log_id'] ?? null);
                if ($id !== null) {
                    $log = $this->emailLogs->find($id);
                    $status = is_array($log) ? (string) ($log['status'] ?? '') : '';
                    if (in_array($status, ['queued', 'retrying', 'processing'], true)) {
                        $this->emailLogs->markFailed($id, $errorCode, $message, $nowUtc);
                    }
                }
                return;
            }

            if ($type === SendPushNotificationJob::TYPE) {
                $id = $this->positiveInt($payload['delivery_id'] ?? null);
                if ($id !== null) {
                    $delivery = $this->pushDeliveries->find($id);
                    $status = is_array($delivery) ? (string) ($delivery['status'] ?? '') : '';
                    if (in_array($status, ['queued', 'retrying', 'processing'], true)) {
                        $this->pushDeliveries->markFailed($id, null, $errorCode, $message, $nowUtc);
                    }
                }
            }
        } catch (Throwable $e) {
            error_log('[sync_queue] could not record failure for ' . $type . ': ' . $e->getMessage());
        }
    }

    private function handlerFor(string $jobType): ?object
    {
        return match ($jobType) {
            SendEmailJob::TYPE => $this->emailJob,
            SendPushNotificationJob::TYPE => $this->pushJob,
            default => null,
        };
    }

    private function positiveInt(mixed $value): ?int
    {
        if (is_int($value) && $value > 0) {
            return $value;
        }
        if (is_string($value) && ctype_digit($value) && (int) $value > 0) {
            return (int) $value;
        }
        return null;
    }

    private function nowUtc(): string
    {
        return $this->clock->now()->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }
}
