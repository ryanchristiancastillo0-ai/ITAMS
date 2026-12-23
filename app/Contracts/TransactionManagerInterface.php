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
}
