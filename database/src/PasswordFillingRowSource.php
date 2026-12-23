<?php
declare(strict_types=1);

namespace Itams\Database;

use Itams\Contracts\PasswordHasherInterface;
use Itams\Database\Contracts\RowSourceInterface;

/**
 * Decorator: passes rows through unchanged, except that user rows without a password get one hash of the given seed password.
 * Lets the demo accounts sign in without any password ever being stored in a data file.
 */
final class PasswordFillingRowSource implements RowSourceInterface
{
    private ?string $hash = null;

    public function __construct(
        private readonly RowSourceInterface $inner,
        private readonly PasswordHasherInterface $hasher,
        private readonly string $password,
    ) {
    }

    public function rows(string $table): array
    {
        $rows = $this->inner->rows($table);
        if ($table !== 'users') {
            return $rows;
        }
        $this->hash ??= $this->hasher->hash($this->password);
        foreach ($rows as &$row) {
            if (($row['password_hash'] ?? null) === null) {
                $row['password_hash'] = $this->hash;
            }
        }
        return $rows;
    }
}
