<?php
declare(strict_types=1);

namespace Itams\Queue;

use DateTimeImmutable;
use DateTimeZone;
use Itams\Contracts\ClockInterface;
use Throwable;

/**
 * CLI background worker: claim one job atomically, release the claim transaction, execute the allowlisted handler,
 * settle the result, repeat. Never runs inside an HTTP request (bin/worker.php enforces CLI only).
 */
final class Worker
{
    /** @var ?\Closure(string):void */
    private readonly ?\Closure $logger;

    /** @param array<string,object> $handlers job_type => handler object with handle(array $job, string $nowUtc): JobResult */
    public function __construct(
        private readonly DatabaseQueue $queue,
        private readonly QueueSettings $settings,
        private readonly array $handlers,
        private readonly ClockInterface $clock,
        ?callable $logger = null,
    ) {
        $this->logger = $logger !== null ? \Closure::fromCallable($logger) : null;
    }

    /**
     * @param array{queue?:string, once?:bool, max_jobs?:int, stop_when_empty?:bool, max_runtime?:int} $options
     * @return array{processed:int, succeeded:int, retried:int, failed:int, uncertain:int, recovered:int, paused:int}
     */
    public function run(array $options = []): array
    {
        $queueName = (string) ($options['queue'] ?? $this->settings->queue);
        $once = (bool) ($options['once'] ?? false);
        $stopWhenEmpty = (bool) ($options['stop_when_empty'] ?? false);
        $maxJobs = max(1, (int) ($options['max_jobs'] ?? $this->settings->workerMaxJobs));
        $maxRuntime = max(1, (int) ($options['max_runtime'] ?? $this->settings->workerMaxRuntime));
        $workerId = (gethostname() ?: 'host') . ':' . getmypid() . ':' . bin2hex(random_bytes(4));
        $started = time();
        $stats = ['processed' => 0, 'succeeded' => 0, 'retried' => 0, 'failed' => 0, 'uncertain' => 0, 'recovered' => 0, 'paused' => 0];

        while (true) {
            $nowUtc = $this->nowUtc();
            $this->recoverStale($queueName, $nowUtc, $stats);

            if ((time() - $started) >= $maxRuntime) {
                $this->log('max runtime reached; stopping');
                break;
            }
            if ($stats['processed'] >= $maxJobs) {
                $this->log('max jobs reached; stopping');
                break;
            }

            $token = self::uuid4();
            $job = $this->queue->claim($queueName, $workerId, $token, $nowUtc);
            if ($job === null) {
                if ($once || $stopWhenEmpty) {
                    break;
                }
                sleep($this->settings->sleepSeconds);
                continue;
            }

            $handler = $this->handlers[(string) $job['job_type']] ?? null;
            if (is_object($handler) && method_exists($handler, 'isEnabled') && !$handler->isEnabled()) {
                // Handler paused by configuration: release without consuming an attempt and wait.
                $stats['paused']++;
                $this->queue->releasePaused((int) $job['id'], $token, $this->utcAfter($nowUtc, max(60, $this->settings->sleepSeconds)), $nowUtc);
                $this->log(sprintf('job #%d %s paused by configuration; released', $job['id'], $job['job_type']));
                if ($once || $stopWhenEmpty) {
                    break;
                }
                sleep($this->settings->sleepSeconds);
                continue;
            }

            $stats['processed']++;
            $nowUtc = $this->nowUtc();
            $result = $this->execute($job, $nowUtc, $handler);
            $this->settle($job, $token, $result, $nowUtc, $stats);
            $this->log(sprintf('job #%d %s -> %s%s', $job['id'], $job['job_type'], $result->outcome, $result->errorCode !== '' ? ' (' . $result->errorCode . ')' : ''));

            unset($job, $result);
            if (function_exists('gc_collect_cycles') && ($stats['processed'] % 50) === 0) {
                gc_collect_cycles();
            }
            if ($once) {
                break;
            }
        }

        return $stats;
    }

    /** @param array<string,mixed> $job */
    private function execute(array $job, string $nowUtc, ?object $handler = null): JobResult
    {
        $type = (string) $job['job_type'];
        $handler ??= $this->handlers[$type] ?? null;
        if (!is_object($handler) || !method_exists($handler, 'handle')) {
            return JobResult::fail('unsupported_job_type', 'No handler is registered for this job type.');
        }
        try {
            $result = $handler->handle($job, $nowUtc);
            return $result instanceof JobResult ? $result : JobResult::fail('invalid_handler_result', 'The job handler returned an invalid result.');
        } catch (Throwable $e) {
            $this->log('job #' . $job['id'] . ' handler error: ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
            return JobResult::retry('unexpected_error', 'The job handler failed unexpectedly.');
        }
    }

    /** @param array<string,mixed> $job @param array<string,int> $stats */
    private function settle(array $job, string $token, JobResult $result, string $nowUtc, array &$stats): void
    {
        $id = (int) $job['id'];
        switch ($result->outcome) {
            case JobResult::OK:
                if ($this->queue->complete($id, $token)) {
                    $stats['succeeded']++;
                }
                break;

            case JobResult::FAIL:
                if ($this->queue->fail($job, $token, $result->errorCode ?: 'failed', $result->errorMessage, $nowUtc)) {
                    $stats['failed']++;
                }
                break;

            case JobResult::UNCERTAIN:
                if ($this->queue->fail($job, $token, $result->errorCode ?: 'delivery_uncertain', $result->errorMessage, $nowUtc)) {
                    $stats['uncertain']++;
                }
                break;

            case JobResult::RETRY:
            default:
                if ((int) $job['attempts'] >= (int) $job['max_attempts']) {
                    if ($this->queue->fail($job, $token, $result->errorCode ?: 'max_attempts_exceeded', $result->errorMessage ?: 'The job failed after its final attempt.', $nowUtc)) {
                        $stats['failed']++;
                    }
                    break;
                }
                $delay = $this->settings->retryDelaySeconds((int) $job['attempts'], $result->retryAfterSeconds);
                $availableAt = $this->utcAfter($nowUtc, $delay);
                if ($this->queue->release($id, $token, $availableAt, $nowUtc)) {
                    $stats['retried']++;
                }
        }
    }

    /** @param array<string,int> $stats */
    private function recoverStale(string $queueName, string $nowUtc, array &$stats): void
    {
        $cutoff = $this->utcBefore($nowUtc, $this->settings->retryAfterSeconds);
        foreach ($this->queue->stale($queueName, $cutoff) as $row) {
            $payloadJson = (string) ($row['payload'] ?? '');
            $payload = json_decode($payloadJson, true);
            $job = [
                'id' => (int) $row['id'],
                'queue' => (string) $row['queue'],
                'job_type' => (string) $row['job_type'],
                'payload' => is_array($payload) ? $payload : [],
                'payload_json' => $payloadJson,
                'attempts' => (int) $row['attempts'],
                'max_attempts' => max(1, (int) $row['max_attempts']),
                'reservation_token' => (string) $row['reservation_token'],
            ];
            $token = (string) $row['reservation_token'];
            if ($token === '') {
                continue;
            }
            $handler = $this->handlers[$job['job_type']] ?? null;
            $result = null;
            if (is_object($handler) && method_exists($handler, 'recoverStale')) {
                try {
                    $candidate = $handler->recoverStale($job, $nowUtc);
                    if ($candidate instanceof JobResult) {
                        $result = $candidate;
                    }
                } catch (Throwable $e) {
                    $this->log('stale job #' . $job['id'] . ' recovery error: ' . get_class($e));
                }
            }
            if ($result === null) {
                $result = $job['attempts'] >= $job['max_attempts']
                    ? JobResult::fail('max_attempts_exceeded', 'The job reservation expired after its final attempt.')
                    : JobResult::retry('stale_released', 'The job reservation expired; the job was released for another attempt.');
            }
            $stats['recovered']++;
            $this->settle($job, $token, $result, $nowUtc, $stats);
            $this->log(sprintf('stale job #%d %s -> %s%s', $job['id'], $job['job_type'], $result->outcome, $result->errorCode !== '' ? ' (' . $result->errorCode . ')' : ''));
        }
    }

    private function nowUtc(): string
    {
        return $this->clock->now()->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }

    private function utcAfter(string $nowUtc, int $seconds): string
    {
        return (new DateTimeImmutable($nowUtc, new DateTimeZone('UTC')))->modify('+' . max(0, $seconds) . ' seconds')->format('Y-m-d H:i:s');
    }

    private function utcBefore(string $nowUtc, int $seconds): string
    {
        return (new DateTimeImmutable($nowUtc, new DateTimeZone('UTC')))->modify('-' . max(0, $seconds) . ' seconds')->format('Y-m-d H:i:s');
    }

    private function log(string $line): void
    {
        if ($this->logger !== null) {
            ($this->logger)($line);
        }
    }

    private static function uuid4(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }
}
