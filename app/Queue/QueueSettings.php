<?php
declare(strict_types=1);

namespace Itams\Queue;

use Itams\Database\Env;
use Itams\Exceptions\Queue\QueueConfigurationException;

/** Queue and worker configuration parsed from .env. */
final class QueueSettings
{
    public const CONNECTION_DATABASE = 'database';
    public const CONNECTION_SYNC = 'sync';
    public const CONNECTIONS = [self::CONNECTION_DATABASE, self::CONNECTION_SYNC];

    /** @param list<int> $backoffSeconds */
    public function __construct(
        public readonly string $connection = self::CONNECTION_DATABASE,
        public readonly string $queue = 'emails',
        public readonly int $maxAttempts = 3,
        public readonly int $sleepSeconds = 2,
        public readonly int $retryAfterSeconds = 120,
        public readonly array $backoffSeconds = [30, 120],
        public readonly int $workerMaxJobs = 100,
        public readonly int $workerMaxRuntime = 3600,
    ) {
    }

    public static function fromEnv(Env $env): self
    {
        $defaults = require BASE_PATH . '/config/queue.php';
        $backoff = array_values(array_map('intval', (array) ($defaults['backoff'] ?? [30, 120])));
        if ($backoff === []) {
            $backoff = [30, 120];
        }

        return new self(
            connection: strtolower(trim((string) $env->get('QUEUE_CONNECTION', (string) $defaults['connection']))),
            queue: trim((string) $env->get('QUEUE_NAME', (string) $defaults['queue'])) ?: (string) $defaults['queue'],
            maxAttempts: self::intValue($env->get('QUEUE_MAX_ATTEMPTS', (string) $defaults['max_attempts']), 1, 10, (int) $defaults['max_attempts']),
            sleepSeconds: self::intValue($env->get('QUEUE_SLEEP_SECONDS', (string) $defaults['sleep_seconds']), 1, 60, (int) $defaults['sleep_seconds']),
            retryAfterSeconds: self::intValue($env->get('QUEUE_RETRY_AFTER', (string) $defaults['retry_after']), 30, 3600, (int) $defaults['retry_after']),
            backoffSeconds: $backoff,
            workerMaxJobs: self::intValue($env->get('WORKER_MAX_JOBS', (string) $defaults['worker_max_jobs']), 1, 100000, (int) $defaults['worker_max_jobs']),
            workerMaxRuntime: self::intValue($env->get('WORKER_MAX_RUNTIME', (string) $defaults['worker_max_runtime']), 10, 86400, (int) $defaults['worker_max_runtime']),
        );
    }

    public function withQueue(string $queue): self
    {
        return new self(
            $this->connection, $queue, $this->maxAttempts, $this->sleepSeconds, $this->retryAfterSeconds,
            $this->backoffSeconds, $this->workerMaxJobs, $this->workerMaxRuntime,
        );
    }

    public function assertValid(): void
    {
        if (!in_array($this->connection, self::CONNECTIONS, true)) {
            throw new QueueConfigurationException('QUEUE_CONNECTION must be "database" or "sync".');
        }
        if ($this->queue === '' || strlen($this->queue) > 40) {
            throw new QueueConfigurationException('QUEUE_NAME is not valid.');
        }
    }

    public function isSync(): bool
    {
        return $this->connection === self::CONNECTION_SYNC;
    }

    public function isDatabase(): bool
    {
        return $this->connection === self::CONNECTION_DATABASE;
    }

    /**
     * Delay before the next attempt. A provider Retry-After is honoured (capped at 15 minutes);
     * otherwise exponential-ish configured backoff (30s, 120s) with +/-20% jitter.
     */
    public function retryDelaySeconds(int $attemptNumber, int $providerRetryAfterSeconds = 0): int
    {
        if ($providerRetryAfterSeconds > 0) {
            return max(1, min(900, $providerRetryAfterSeconds));
        }
        $index = max(0, $attemptNumber - 1);
        $base = (int) ($this->backoffSeconds[$index] ?? $this->backoffSeconds[count($this->backoffSeconds) - 1]);
        $jitter = random_int(80, 120) / 100;
        return max(1, (int) round($base * $jitter));
    }

    private static function intValue(?string $raw, int $min, int $max, int $fallback): int
    {
        if ($raw === null || !preg_match('/^\d+$/', trim($raw))) {
            return $fallback;
        }
        return max($min, min($max, (int) trim($raw)));
    }
}
