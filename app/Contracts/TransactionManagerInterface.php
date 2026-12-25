<?php
declare(strict_types=1);

namespace Itams\Contracts;

/** Runs several writes as one unit: all succeed or none do. Nested calls join the outer transaction. */
interface TransactionManagerInterface
{
    /**
     * @template T
     * @param callable():T $work
     * @return T
     */
    public function run(callable $work): mixed;

    /**
     * Runs $callback after the outermost transaction commits successfully.
     * When no transaction is active, runs it immediately.
     * Callbacks must not throw; they run after commit so they cannot roll business data back.
     */
    public function afterCommit(callable $callback): void;

    /** True while a managed transaction is active (including nested joins). */
    public function inTransaction(): bool;
}
