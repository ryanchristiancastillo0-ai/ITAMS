<?php
declare(strict_types=1);

namespace Itams\Exceptions;

final class ThrottledException extends DomainException
{
    public function status(): int
    {
        return 429;
    }
}
