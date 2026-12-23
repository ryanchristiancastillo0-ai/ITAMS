<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

final class TransactionSeeder extends TableSeeder
{
    protected function tables(): array
    {
        return ['issuances', 'issuance_lines', 'transfers', 'returns'];
    }
}
