<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

final class InventorySeeder extends TableSeeder
{
    protected function tables(): array
    {
        return ['assets', 'assignments', 'supply_balances', 'stock_movements', 'receipts', 'receipt_lines', 'physical_counts'];
    }
}
