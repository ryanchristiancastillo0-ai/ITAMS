<?php
declare(strict_types=1);

namespace Itams\Exceptions;

final class AuthenticationException extends DomainException
{
    public function status(): int
    {
        return 401;
    }
}
