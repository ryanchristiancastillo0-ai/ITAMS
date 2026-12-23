<?php
declare(strict_types=1);

namespace Itams\Database\Contracts;

/** Drops every table. Kept apart from SqlExecutorInterface so only code that needs it depends on it. */
interface SchemaResetInterface
{
    public function dropAllTables(): void;
}
