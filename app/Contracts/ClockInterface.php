<?php
declare(strict_types=1);

namespace Itams\Contracts;

use DateTimeImmutable;

interface ClockInterface
{
    public function now(): DateTimeImmutable;

    /** Today as Y-m-d. */
    public function today(): string;
}
