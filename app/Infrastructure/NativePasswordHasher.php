<?php
declare(strict_types=1);

namespace Itams\Infrastructure;

use Itams\Contracts\PasswordHasherInterface;

/** PHP's built-in password_hash (bcrypt/argon, salted, upgradeable). No library needed. */
final class NativePasswordHasher implements PasswordHasherInterface
{
    public function hash(string $plain): string
    {
        return password_hash($plain, PASSWORD_DEFAULT);
    }

    public function verify(string $plain, string $hash): bool
    {
        return password_verify($plain, $hash);
    }
}
