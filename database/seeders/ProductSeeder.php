<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

final class ProductSeeder extends TableSeeder
{
    protected function tables(): array
    {
        return ['categories', 'suppliers', 'products'];
    }
}
