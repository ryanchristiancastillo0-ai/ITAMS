<?php
declare(strict_types=1);

namespace Itams\Infrastructure;

use Itams\Contracts\TransactionManagerInterface;
use PDO;
use Throwable;

final class PdoTransactionManager implements TransactionManagerInterface
{
    private int $depth = 0;

    public function __construct(private readonly PDO $pdo)
    {
    }

    public function run(callable $work): mixed
    {
        if ($this->depth > 0) {
            return $work(); // join the outer transaction
        }
        $this->pdo->beginTransaction();
        $this->depth = 1;
        try {
            $result = $work();
            $this->pdo->commit();
            return $result;
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        } finally {
            $this->depth = 0;
        }
    }
}
