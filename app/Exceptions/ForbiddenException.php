<?php
declare(strict_types=1);

namespace Itams\Exceptions;

final class ForbiddenException extends DomainException
{
    public function __construct(string $message = 'You do not have permission to do this.')
    {
        parent::__construct($message);
    }

    public function status(): int
    {
        return 403;
    }
}
