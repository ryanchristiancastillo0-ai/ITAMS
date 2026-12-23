<?php
declare(strict_types=1);

namespace Itams\Database\Contracts;

/** Runs one SQL statement. The migrator depends on this, never on PDO directly. */
interface SqlExecutorInterface
{
    public function execute(string $sql): void;
}
