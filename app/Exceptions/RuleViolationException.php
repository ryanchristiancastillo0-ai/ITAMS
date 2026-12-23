<?php
declare(strict_types=1);

namespace Itams\Exceptions;

/** A business rule said no (for example "cannot deactivate a department that still has active employees"). */
final class RuleViolationException extends DomainException
{
    public function status(): int
    {
        return 409;
    }
}
