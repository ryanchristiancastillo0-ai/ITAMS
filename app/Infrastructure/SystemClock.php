<?php
declare(strict_types=1);

namespace Itams\Infrastructure;

use DateTimeImmutable;
use DateTimeZone;
use Itams\Contracts\ClockInterface;

final class SystemClock implements ClockInterface
{
    public function __construct(private readonly string $timezone = 'Asia/Manila')
    {
    }

    public function now(): DateTimeImmutable
    {
        return new DateTimeImmutable('now', new DateTimeZone($this->timezone));
    }

    public function today(): string
    {
        return $this->now()->format('Y-m-d');
    }
}
