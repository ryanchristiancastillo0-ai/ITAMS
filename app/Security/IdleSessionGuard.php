<?php
declare(strict_types=1);

namespace Itams\Security;

/**
 * Signs a person out after a period with no real activity. Background polling is "passive": it is checked against the limit
 * but never counts as activity, so an unattended open tab cannot keep a session alive forever.
 */
final class IdleSessionGuard
{
    public function __construct(private readonly int $idleSeconds)
    {
    }

    /**
     * @param array<string,mixed> $session
     * @return bool false when the session had expired (the sign-in has been removed from $session)
     */
    public function check(array &$session, int $now, bool $passive): bool
    {
        if (!isset($session['user']) && !isset($session['demo_role'])) {
            return true; // nobody is signed in
        }
        $last = (int) ($session['last_activity'] ?? $now);
        if ($now - $last > $this->idleSeconds) {
            unset($session['user'], $session['demo_role'], $session['last_activity']);
            return false;
        }
        if (!$passive || !isset($session['last_activity'])) {
            $session['last_activity'] = $now;
        }
        return true;
    }
}
