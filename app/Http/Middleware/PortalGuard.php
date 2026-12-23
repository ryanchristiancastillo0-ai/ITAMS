<?php
declare(strict_types=1);

/**
 * Request guard for every application page.
 *  1. Signed out            -> redirect to /login
 *  2. Wrong portal         -> 403 (an Admin cannot open /it-staff/..., and nobody opens another role's portal)
 *  3. Missing capability   -> 403
 * Demo guardrail only: the real application must run the same checks on the server against a real session,
 * and re-check record ownership for every `.own` capability.
 */
final class PortalGuard
{
    /** @param array<string,mixed> $params route params: portal (role id) and cap (capability) */
    public static function allow(array $params): bool
    {
        if (!Auth::check()) {
            header('Location: /login');
            return false;
        }
        $portal = $params['portal'] ?? null;
        $cap = $params['cap'] ?? null;
        $ok = ($portal === null || $portal === Auth::role()) && ($cap === null || Auth::can((string) $cap));
        if (!$ok) {
            http_response_code(403);
            View::render('pages/errors/403', ['title' => 'Access denied', 'home' => Auth::home()]);
        }
        return $ok;
    }
}
