<?php
declare(strict_types=1);

namespace Itams\Exceptions;

use RuntimeException;

/** Base for errors the user can understand. Controllers turn these into 4xx responses; anything else is a 500. */
abstract class DomainException extends RuntimeException
{
    abstract public function status(): int;

    /** @return array<string,string> field => message */
    public function fields(): array
    {
        return [];
    }
}
