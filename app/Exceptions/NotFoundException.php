<?php
declare(strict_types=1);

namespace Itams\Exceptions;

final class NotFoundException extends DomainException
{
    public function status(): int
    {
        return 404;
    }
}
