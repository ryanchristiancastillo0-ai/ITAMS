<?php
declare(strict_types=1);

/**
 * Defaults for the database-backed job queue and CLI worker. Real values come from .env through
 * Itams\Queue\QueueSettings.
 */
return [
    'connection' => 'database',
    'queue' => 'notifications',
    'max_attempts' => 3,
    'sleep_seconds' => 2,
    'retry_after' => 120,
    'backoff' => [30, 120],
    'worker_max_jobs' => 100,
    'worker_max_runtime' => 3600,
];
