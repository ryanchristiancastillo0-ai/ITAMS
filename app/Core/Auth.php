<?php
declare(strict_types=1);

/**
 * DEVELOPMENT-ONLY demo identity. This is NOT authentication: no credentials exist yet.
 * The session stores only a role id; the user is looked up from config/roles.php.
 * A missing or unknown role means "signed out" and is never defaulted to a privileged role.
 * Real authentication, session handling and authorization must be implemented on the backend.
 */
final class Auth
{
    /** @var array<string,array<string,mixed>>|null */
    private static ?array $roles = null;
    /** @var array<string,list<string>>|null */
    private static ?array $caps = null;

    /** @return array<string,array<string,mixed>> */
    public static function roles(): array
    {
        return self::$roles ??= require BASE_PATH . '/config/roles.php';
    }

    /** @return array<string,list<string>> capability => roles */
    private static function matrix(): array
    {
        return self::$caps ??= require BASE_PATH . '/config/permissions.php';
    }

    /** Signed-in role id, or null when signed out. */
    public static function role(): ?string
    {
        // A real sign-in (AuthService) stores the user; the demo role is only honoured while demo mode is on.
        $r = $_SESSION['user']['role'] ?? (demo_mode() ? ($_SESSION['demo_role'] ?? null) : null);
        return is_string($r) && isset(self::roles()[$r]) ? $r : null;
    }

    public static function check(): bool
    {
        return self::role() !== null;
    }

    public static function login(string $role): bool
    {
        if (!isset(self::roles()[$role])) {
            return false;
        }
        session_regenerate_id(true);
        unset($_SESSION['user']);
        $_SESSION['demo_role'] = $role;
        return true;
    }

    public static function logout(): void
    {
        unset($_SESSION['demo_role'], $_SESSION['user'], $_SESSION['theme'], $_SESSION['theme_force']);
        session_regenerate_id(true);
    }

    public static function roleLabel(): string
    {
        $r = self::role();
        return $r ? (string) self::roles()[$r]['label'] : '';
    }

    /** URL segment of the signed-in portal, e.g. "it-staff". */
    public static function prefix(): string
    {
        $r = self::role();
        return $r ? (string) self::roles()[$r]['prefix'] : '';
    }

    public static function home(): string
    {
        $r = self::role();
        return $r ? (string) self::roles()[$r]['home'] : '/login';
    }

    /** Role id that owns a portal URL segment, or null. */
    public static function roleForPrefix(string $prefix): ?string
    {
        foreach (self::roles() as $id => $def) {
            if ($def['prefix'] === $prefix) {
                return $id;
            }
        }
        return null;
    }

    public static function can(string $capability, ?string $role = null): bool
    {
        $role ??= self::role();
        return $role !== null && in_array($role, self::matrix()[$capability] ?? [], true);
    }

    /** Capabilities held by a role (sent to the browser as ctx.caps). @return list<string> */
    public static function caps(?string $role = null): array
    {
        $role ??= self::role();
        if ($role === null) {
            return [];
        }
        return array_values(array_filter(array_keys(self::matrix()), fn ($c) => self::can($c, $role)));
    }

    /** @var array<string,?string> per-request cache of employee avatar URLs */
    private static array $avatars = [];

    /** @return array{name:string,initials:string,email:string,id:string,avatarUrl:?string} */
    public static function user(): array
    {
        $r = self::role();
        if ($r === null) {
            return ['name' => '', 'initials' => '', 'email' => '', 'id' => '', 'avatarUrl' => null];
        }
        $u = $_SESSION['user'] ?? null;
        if (is_array($u)) {
            $avatar = array_key_exists('avatarUrl', $u) ? ($u['avatarUrl'] !== null ? (string) $u['avatarUrl'] : null) : self::avatarFor((string) $u['id']);
            return ['name' => (string) $u['name'], 'initials' => (string) $u['initials'], 'email' => (string) $u['email'], 'id' => (string) $u['id'], 'avatarUrl' => $avatar];
        }
        $demo = self::roles()[$r]['demo'];
        $demo['avatarUrl'] = self::avatarFor((string) ($demo['id'] ?? ''));
        return $demo;
    }

    /** Look up the avatar URL from the employee record (used for demo identities and sessions without a cached value). */
    private static function avatarFor(string $employeeId): ?string
    {
        if ($employeeId === '') {
            return null;
        }
        if (array_key_exists($employeeId, self::$avatars)) {
            return self::$avatars[$employeeId];
        }
        try {
            $stmt = container()->get(\PDO::class)->prepare('SELECT avatar_url FROM employees WHERE id = ?');
            $stmt->execute([$employeeId]);
            $value = $stmt->fetchColumn();
            return self::$avatars[$employeeId] = is_string($value) && trim($value) !== '' ? trim($value) : null;
        } catch (\Throwable $e) {
            return self::$avatars[$employeeId] = null;
        }
    }
}
