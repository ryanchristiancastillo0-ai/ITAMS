<?php
declare(strict_types=1);

/**
 * Defaults for job dispatch and the CLI worker. Real values come from .env through
 * Itams\Queue\QueueSettings.
 *
 * QUEUE_CONNECTION=database keeps the existing DB-backed worker flow.
 * QUEUE_CONNECTION=sync executes newly dispatched jobs during the current request (after commit).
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
