<?php
declare(strict_types=1);

namespace Itams\Database\Contracts;

/** Remembers which migrations ran, grouped in batches so the last batch can be rolled back. */
interface MigrationLogInterface
{
    public function prepare(): void;

    /** @return array<string,int> migration name => batch number */
    public function applied(): array;

    public function nextBatch(): int;

    public function record(string $name, int $batch): void;

    public function forget(string $name): void;
}
