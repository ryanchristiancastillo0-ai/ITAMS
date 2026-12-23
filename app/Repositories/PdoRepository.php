<?php
declare(strict_types=1);

namespace Itams\Repositories;

use PDO;

/** Shared query helpers. Every repository uses prepared statements only; values are never concatenated into SQL. */
abstract class PdoRepository
{
    public function __construct(protected readonly PDO $pdo)
    {
    }

    /** @param list<mixed> $params @return list<array<string,mixed>> */
    protected function query(string $sql, array $params = []): array
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** @param list<mixed> $params @return array<string,mixed>|null */
    protected function one(string $sql, array $params = []): ?array
    {
        return $this->query($sql, $params)[0] ?? null;
    }

    /** @param list<mixed> $params */
    protected function scalar(string $sql, array $params = []): mixed
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchColumn();
    }

    /** @param list<mixed> $params */
    protected function run(string $sql, array $params = []): int
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->rowCount();
    }
}
