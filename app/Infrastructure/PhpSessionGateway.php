<?php
declare(strict_types=1);

namespace Itams\Infrastructure;

use Itams\Contracts\SessionGatewayInterface;

/** Sign-in state in $_SESSION. Regenerates the session id on every change of identity (prevents session fixation). */
final class PhpSessionGateway implements SessionGatewayInterface
{
    public function signIn(array $user): void
    {
        session_regenerate_id(true);
        unset($_SESSION['demo_role']);
        $_SESSION['user'] = $user;
    }

    public function signOut(): void
    {
        unset($_SESSION['user'], $_SESSION['demo_role']);
        session_regenerate_id(true);
    }

    public function failures(string $key, int $seconds): int
    {
        $cut = time() - $seconds;
        $list = array_filter($_SESSION['login_failures'][$key] ?? [], static fn (int $t): bool => $t >= $cut);
        return count($list);
    }

    public function recordFailure(string $key): void
    {
        $_SESSION['login_failures'][$key][] = time();
    }

    public function clearFailures(string $key): void
    {
        unset($_SESSION['login_failures'][$key]);
    }
}
