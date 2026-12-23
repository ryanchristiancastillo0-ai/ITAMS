<?php
declare(strict_types=1);

namespace Itams\Database\Contracts;

/** Supplies seed rows for a table. Today a folder of JSON files; swap for CSV or an API without touching any seeder. */
interface RowSourceInterface
{
    /** @return list<array<string,mixed>> */
    public function rows(string $table): array;
}
