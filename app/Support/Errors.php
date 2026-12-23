<?php
declare(strict_types=1);

namespace Itams\Support;

use Itams\Exceptions\ValidationException;

/** Collects field errors so a service can report every problem at once, then throw one ValidationException. */
final class Errors
{
    /** @var array<string,string> */
    private array $fields = [];

    public function add(string $field, string $message): void
    {
        $this->fields[$field] ??= $message; // first message per field wins
    }

    public function has(string $field): bool
    {
        return isset($this->fields[$field]);
    }

    public function throwIfAny(): void
    {
        if ($this->fields !== []) {
            throw new ValidationException($this->fields);
        }
    }
}
