<?php
declare(strict_types=1);

namespace Itams\Database;

use Itams\Database\Contracts\SchemaResetInterface;
use Itams\Database\Contracts\SqlExecutorInterface;
use PDO;

/** PDO/MySQL implementation of the two small schema interfaces. */
final class PdoSchemaManager implements SqlExecutorInterface, SchemaResetInterface
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    public function execute(string $sql): void
    {
        $this->pdo->exec($sql);
    }

    public function dropAllTables(): void
    {
        $tables = $this->pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        try {
            foreach ($tables as $table) {
                $this->pdo->exec('DROP TABLE IF EXISTS `' . str_replace('`', '', (string) $table) . '`');
            }
        } finally {
            $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        }
    }
}
