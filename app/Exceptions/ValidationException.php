<?php
declare(strict_types=1);

namespace Itams\Exceptions;

final class ValidationException extends DomainException
{
    /** @param array<string,string> $fields */
    public function __construct(private readonly array $fields, string $message = 'Please correct the highlighted fields.')
    {
        parent::__construct($message);
    }

    public function status(): int
    {
        return 422;
    }

    public function fields(): array
    {
        return $this->fields;
    }
}
