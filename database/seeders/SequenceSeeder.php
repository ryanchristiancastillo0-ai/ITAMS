<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

/** Clears the id counters so they restart after the seeded rows (they rebuild themselves from the tables on first use). */
final class SequenceSeeder extends TableSeeder
{
    protected function tables(): array
    {
        return ['sequences'];
    }
}
