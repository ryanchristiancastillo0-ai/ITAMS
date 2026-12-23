<?php
declare(strict_types=1);

namespace Itams\Database;

use RuntimeException;

/**
 * Single job: turn the text of a .sql file into a Migration.
 * Format: "-- +migrate Up" section, then "-- +migrate Down" section; statements end with a semicolon at the end of a line.
 */
final class SqlMigrationParser
{
    public function parse(string $name, string $contents): Migration
    {
        $contents = str_replace("\r\n", "\n", $contents);
        if (!preg_match('/^--\s*\+migrate\s+Up\s*$(.*?)(?:^--\s*\+migrate\s+Down\s*$(.*))?\z/ms', $contents, $m)) {
            throw new RuntimeException("Migration $name has no '-- +migrate Up' section.");
        }
        return new Migration($name, $this->statements($m[1] ?? ''), $this->statements($m[2] ?? ''));
    }

    /** @return list<string> */
    private function statements(string $sql): array
    {
        $out = [];
        $buffer = '';
        foreach (explode("\n", $sql) as $line) {
            if (str_starts_with(ltrim($line), '--')) {
                continue; // whole-line comment
            }
            $buffer .= $line . "\n";
            if (preg_match('/;\s*$/', $line)) {
                $out[] = trim($buffer);
                $buffer = '';
            }
        }
        if (trim($buffer) !== '') {
            $out[] = trim($buffer);
        }
        return $out;
    }
}
