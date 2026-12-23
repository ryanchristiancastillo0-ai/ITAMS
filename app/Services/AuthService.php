<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\ClockInterface;
use Itams\Contracts\PasswordHasherInterface;
use Itams\Contracts\SessionGatewayInterface;
use Itams\Contracts\UserRepositoryInterface;
use Itams\Exceptions\AuthenticationException;
use Itams\Exceptions\ThrottledException;

/** Email + password sign-in. Failure messages are identical for every cause so they never reveal which accounts exist. */
final class AuthService
{
    private const MAX_FAILURES = 5;
    private const WINDOW_SECONDS = 900;

    public function __construct(
        private readonly UserRepositoryInterface $users,
        private readonly PasswordHasherInterface $hasher,
        private readonly SessionGatewayInterface $session,
        private readonly ClockInterface $clock,
    ) {
    }

    /** @return array{id:string,name:string,email:string,initials:string,role:string,avatarUrl:?string} */
    public function login(string $email, string $password, string $clientKey = ''): array
    {
        $email = mb_strtolower(trim($email));
        $key = $email . '|' . $clientKey;
        if ($this->session->failures($key, self::WINDOW_SECONDS) >= self::MAX_FAILURES) {
            throw new ThrottledException('Too many failed attempts. Please wait a few minutes and try again.');
        }

        $user = $email !== '' && $password !== '' ? $this->users->findByEmail($email) : null;
        // Always run one hash check so a missing account takes about as long as a wrong password.
        $valid = $this->hasher->verify($password, $user['passwordHash'] ?? $this->hasher->hash('placeholder'));
        $allowed = $user !== null && $user['passwordHash'] !== null && $valid && $user['status'] === 'Active' && $user['employeeStatus'] === 'active';
        if (!$allowed) {
            $this->session->recordFailure($key);
            throw new AuthenticationException('Incorrect email or password.');
        }

        $this->session->clearFailures($key);
        $identity = [
            'id' => $user['employeeId'], 'name' => $user['name'], 'email' => $user['email'],
            'initials' => $this->initials($user['name']), 'role' => $user['roleId'],
            'avatarUrl' => $user['avatarUrl'] ?? null,
        ];
        $this->session->signIn($identity);
        $this->users->touchLastLogin($user['id'], $this->clock->today());
        return $identity;
    }

    public function logout(): void
    {
        $this->session->signOut();
    }

    private function initials(string $name): string
    {
        $parts = preg_split('/\s+/u', trim($name)) ?: [];
        $first = mb_substr($parts[0] ?? '', 0, 1);
        $last = count($parts) > 1 ? mb_substr($parts[count($parts) - 1], 0, 1) : '';
        return mb_strtoupper($first . $last);
    }
}
