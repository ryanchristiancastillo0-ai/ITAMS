<?php
declare(strict_types=1);

namespace Itams\Database;

use Itams\Database\Contracts\TableWriterInterface;
use InvalidArgumentException;
use PDO;

/** Bulk INSERT in chunks using prepared statements. Table and column names are validated, values are always bound. */
final class PdoTableWriter implements TableWriterInterface
{
    private const CHUNK = 200;

    public function __construct(private readonly PDO $pdo)
    {
    }

    public function truncate(string $table): void
    {
        $this->pdo->exec('DELETE FROM ' . $this->ident($table));
    }

    public function insert(string $table, array $rows): int
    {
        if ($rows === []) {
            return 0;
        }
        $columns = array_keys($rows[0]);
        $list = implode(', ', array_map([$this, 'ident'], $columns));
        $one = '(' . implode(', ', array_fill(0, count($columns), '?')) . ')';
        $written = 0;
        foreach (array_chunk($rows, self::CHUNK) as $chunk) {
            $stmt = $this->pdo->prepare('INSERT INTO ' . $this->ident($table) . " ($list) VALUES " . implode(', ', array_fill(0, count($chunk), $one)));
            $values = [];
            foreach ($chunk as $row) {
                foreach ($columns as $c) {
                    $values[] = $row[$c] ?? null;
                }
            }
            $stmt->execute($values);
            $written += count($chunk);
        }
        return $written;
    }

    public function withoutForeignKeyChecks(callable $work): void
    {
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        try {
            $work();
        } finally {
            $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        }
    }

    private function ident(string $name): string
    {
        if (!preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $name)) {
            throw new InvalidArgumentException("Unsafe identifier: $name");
        }
        return '`' . $name . '`';
    }
}
