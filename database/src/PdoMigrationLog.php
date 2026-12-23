<?php
declare(strict_types=1);

namespace Itams\Database;

use Itams\Database\Contracts\MigrationLogInterface;
use PDO;

/** Keeps the `migrations` bookkeeping table. */
final class PdoMigrationLog implements MigrationLogInterface
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    public function prepare(): void
    {
        $this->pdo->exec('CREATE TABLE IF NOT EXISTS migrations (
            name VARCHAR(190) NOT NULL PRIMARY KEY,
            batch INT UNSIGNED NOT NULL,
            applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    }

    public function applied(): array
    {
        $out = [];
        foreach ($this->pdo->query('SELECT name, batch FROM migrations ORDER BY name') as $row) {
            $out[$row['name']] = (int) $row['batch'];
        }
        return $out;
    }

    public function nextBatch(): int
    {
        return (int) $this->pdo->query('SELECT COALESCE(MAX(batch), 0) + 1 FROM migrations')->fetchColumn();
    }

    public function record(string $name, int $batch): void
    {
        $this->pdo->prepare('INSERT INTO migrations (name, batch) VALUES (?, ?)')->execute([$name, $batch]);
    }

    public function forget(string $name): void
    {
        $this->pdo->prepare('DELETE FROM migrations WHERE name = ?')->execute([$name]);
    }
}
