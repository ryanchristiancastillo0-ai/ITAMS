<?php
declare(strict_types=1);

namespace Itams\Database;

/** One migration: a name plus the SQL statements that apply and undo it. A plain value object. */
final class Migration
{
    /**
     * @param list<string> $up
     * @param list<string> $down
     */
    public function __construct(
        public readonly string $name,
        public readonly array $up,
        public readonly array $down,
    ) {
    }
}
