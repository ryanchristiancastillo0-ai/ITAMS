<?php
declare(strict_types=1);

namespace Itams\Contracts;

/** The only door to the PHP session for sign-in state, so services can be tested without a real session. */
interface SessionGatewayInterface
{
    /** @param array{id:string,name:string,email:string,initials:string,role:string,avatarUrl?:?string} $user */
    public function signIn(array $user): void;

    public function signOut(): void;

    /** Failed sign-in attempts recorded for this key in the last $seconds. */
    public function failures(string $key, int $seconds): int;

    public function recordFailure(string $key): void;

    public function clearFailures(string $key): void;
}
