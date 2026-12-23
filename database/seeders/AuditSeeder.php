<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

final class AuditSeeder extends TableSeeder
{
    protected function tables(): array
    {
        return ['record_events', 'audit_logs', 'settings'];
    }
}
