<?php
declare(strict_types=1);

namespace Itams\Notifications\Rules;

use DateTimeImmutable;
use PDO;

abstract class RuleBase
{
    public function __construct(protected readonly PDO $pdo)
    {
    }

    /** @param list<mixed> $params @return list<array<string,mixed>> */
    protected function rows(string $sql, array $params = []): array
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    protected function plusDays(string $today, int $days): string
    {
        return (new DateTimeImmutable($today))->modify(($days >= 0 ? '+' : '') . $days . ' day')->format('Y-m-d');
    }

    protected function daysBetween(string $from, string $to): int
    {
        return (int) (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->format('%r%a');
    }

    protected function inDays(int $n): string
    {
        return $n <= 0 ? 'today' : ($n === 1 ? 'tomorrow' : "in $n days");
    }
}
