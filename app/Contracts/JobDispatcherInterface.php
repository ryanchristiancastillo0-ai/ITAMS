<?php
declare(strict_types=1);

namespace Itams\Contracts;

/**
 * Dispatches a background job. The active implementation is selected by QUEUE_CONNECTION:
 * database mode persists the job for the CLI worker; sync mode executes it during the current request
 * (after the outermost transaction commits).
 */
interface JobDispatcherInterface
{
    /**
     * @param array<string,mixed> $payload
     */
    public function enqueue(
        string $queue,
        string $jobType,
        array $payload,
        ?string $dedupeKey,
        string $nowUtc,
        ?int $maxAttempts = null,
    ): int;
}
