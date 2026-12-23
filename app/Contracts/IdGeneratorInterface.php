<?php
declare(strict_types=1);

namespace Itams\Contracts;

/** Produces the next human-readable id for a record type, e.g. next('DEP', 'DEP-', 2) => "DEP-09". Call inside a transaction. */
interface IdGeneratorInterface
{
    public function next(string $sequence, string $prefix, int $width): string;
}
