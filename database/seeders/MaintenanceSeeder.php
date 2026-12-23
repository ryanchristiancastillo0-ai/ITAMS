<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

final class MaintenanceSeeder extends TableSeeder
{
    protected function tables(): array
    {
        return ['repairs', 'incidents', 'retirements', 'clearances', 'clearance_items'];
    }
}
