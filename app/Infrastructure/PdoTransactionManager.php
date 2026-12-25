<?php
declare(strict_types=1);

namespace Itams\Infrastructure;

use Itams\Contracts\TransactionManagerInterface;
use PDO;
use Throwable;

final class PdoTransactionManager implements TransactionManagerInterface
{
    private int $depth = 0;
    /** @var list<callable():void> */
    private array $pendingCallbacks = [];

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
        $this->pendingCallbacks = [];
        try {
            $result = $work();
            $this->pdo->commit();
        } catch (Throwable $e) {
            $this->pendingCallbacks = [];
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            $this->depth = 0;
            throw $e;
        }

        $callbacks = $this->pendingCallbacks;
        $this->pendingCallbacks = [];
        $this->depth = 0;
        $this->runAfterCommitCallbacks($callbacks);
        return $result;
    }

    public function afterCommit(callable $callback): void
    {
        if ($this->depth === 0) {
            $callback();
            return;
        }
        $this->pendingCallbacks[] = $callback;
    }

    public function inTransaction(): bool
    {
        return $this->depth > 0;
    }

    /** @param list<callable():void> $callbacks */
    private function runAfterCommitCallbacks(array $callbacks): void
    {
        foreach ($callbacks as $callback) {
            try {
                $callback();
            } catch (Throwable $e) {
                // After-commit callbacks must never break a committed business operation.
                // Dispatchers are expected to handle their own errors; this is a last-resort guard.
                error_log('[transaction.after_commit] ' . get_class($e) . ': ' . $e->getMessage());
            }
        }
    }
}
