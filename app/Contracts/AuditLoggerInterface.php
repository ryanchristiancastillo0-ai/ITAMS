<?php
declare(strict_types=1);

namespace Itams\Contracts;

/** Appends one entry to the audit trail. Entries can never be edited or deleted through the application. */
interface AuditLoggerInterface
{
    /**
     * @param array<string,mixed>|null $before
     * @param array<string,mixed>|null $after
     */
    public function record(string $action, string $module, string $record, ?array $before = null, ?array $after = null, string $reason = ''): void;
}
