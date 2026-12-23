<?php
declare(strict_types=1);

namespace Itams\Database\Contracts;

/** Bulk-writes seed rows. Seeders depend on this, so they never know which database is behind it. */
interface TableWriterInterface
{
    public function truncate(string $table): void;

    /** @param list<array<string,mixed>> $rows each row is column => value */
    public function insert(string $table, array $rows): int;

    /** Runs $work with foreign-key checks off (seeding order must not matter for reference data). */
    public function withoutForeignKeyChecks(callable $work): void;
}
