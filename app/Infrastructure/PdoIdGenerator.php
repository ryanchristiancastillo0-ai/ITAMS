<?php
declare(strict_types=1);

namespace Itams\Infrastructure;

use Itams\Contracts\IdGeneratorInterface;
use PDO;
use RuntimeException;

/**
 * One counter per record type in the `sequences` table. The UPDATE locks the counter row until the surrounding transaction
 * ends, so two people saving at the same time can never receive the same id. A counter that does not exist yet starts
 * after the highest value already in the table, so seeded data and new records never collide.
 * Portable SQL (MySQL and SQLite). The sequence name is the table name (column `id`) unless $tables maps it to "table" or "table.column".
 */
final class PdoIdGenerator implements IdGeneratorInterface
{
    /** @param array<string,string> $tables sequence name => table or table.column */
    public function __construct(private readonly PDO $pdo, private readonly array $tables = ['audit' => 'audit_logs', 'notification_change' => 'notifications.change_seq'])
    {
    }

    public function next(string $sequence, string $prefix, int $width): string
    {
        $up = $this->pdo->prepare('UPDATE sequences SET current_value = current_value + 1 WHERE name = ?');
        $up->execute([$sequence]);
        if ($up->rowCount() === 0) {
            $n = $this->highest($sequence, $prefix) + 1;
            $this->pdo->prepare('INSERT INTO sequences (name, current_value) VALUES (?, ?)')->execute([$sequence, $n]);
        } else {
            $sel = $this->pdo->prepare('SELECT current_value FROM sequences WHERE name = ?');
            $sel->execute([$sequence]);
            $n = (int) $sel->fetchColumn();
        }
        if ($n < 1) {
            throw new RuntimeException("Could not allocate an id for $sequence.");
        }
        return $prefix . str_pad((string) $n, $width, '0', STR_PAD_LEFT);
    }

    private function highest(string $sequence, string $prefix): int
    {
        $target = $this->tables[$sequence] ?? $sequence;
        if (!preg_match('/^([a-z_]+)(?:\.([a-z_]+))?$/', $target, $m)) {
            throw new RuntimeException('Invalid sequence name.');
        }
        [$table, $col] = [$m[1], $m[2] ?? 'id'];
        $stmt = $this->pdo->prepare("SELECT COALESCE(MAX(CAST(SUBSTR($col, ?) AS UNSIGNED)), 0) FROM $table WHERE $col LIKE ?");
        $stmt->execute([strlen($prefix) + 1, $prefix . '%']);
        return (int) $stmt->fetchColumn();
    }
}
