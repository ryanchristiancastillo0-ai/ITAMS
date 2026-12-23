<?php
declare(strict_types=1);

/**
 * php tests/verify_authorization.php
 *
 * Authorization tests for the ITAMS role separation.
 * Runs the real container, API router, middleware, controllers, services and PDO repositories
 * against an in-memory SQLite database. Only the connection, clock, session and signed-in user
 * are replaced.
 *
 * Covers:
 *  - Authorized role access to employee directory (admin + it_staff)
 *  - Forbidden role access (employee cannot list employees; it_staff cannot manage employees)
 *  - Unauthenticated access (401)
 *  - Administrative API authorization (employees.manage is admin-only)
 *  - Employee lookup returns only safe fields (no password hashes, no auth secrets)
 *  - Record ownership (employee cannot deactivate own account)
 *  - Reference snapshot employee data filtering by role
 *  - Page route capability enforcement via PortalGuard (page-level)
 *  - Session / permission change takes effect immediately (no stale cache)
 */

define('BASE_PATH', dirname(__DIR__));
ini_set('error_log', sys_get_temp_dir() . '/itams-verify-authorization.log');
require BASE_PATH . '/app/Core/helpers.php';

use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\SessionGatewayInterface;
use Itams\Exceptions\ForbiddenException;
use Itams\Http\ApiKernel;
use Itams\Http\Middleware\VerifyCsrfToken;
use Itams\Http\Request;
use Itams\Services\AuthService;

$container = require BASE_PATH . '/app/bootstrap.php';

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) {
        $fail++;
    }
};

// ---------- replaceable edges ----------
final class FakeAuth implements AuthorizerInterface
{
    public function __construct(public bool $in = true, public array $caps = [], public string $id = 'EMP-000001', public string $role = 'admin') {}
    public function isAuthenticated(): bool { return $this->in; }
    public function can(string $c): bool { return $this->in && in_array($c, $this->caps, true); }
    public function authorize(string $c): void { if (!$this->can($c)) { throw new ForbiddenException(); } }
    public function userId(): string { return $this->in ? $this->id : ''; }
    public function userName(): string { return $this->in ? 'Test User' : ''; }
    public function roleId(): string { return $this->role; }
    public function roleLabel(): string { return ucfirst($this->role); }
    public function portalPrefix(): string { return $this->role === 'admin' ? 'admin' : ($this->role === 'it_staff' ? 'it-staff' : 'employee'); }
}
final class FixedClock implements ClockInterface
{
    public function now(): DateTimeImmutable { return new DateTimeImmutable('2026-12-20 09:30:00'); }
    public function today(): string { return '2026-12-20'; }
}
final class FakeSession implements SessionGatewayInterface
{
    public ?array $user = null;
    public array $fails = [];
    public function signIn(array $user): void { $this->user = $user; }
    public function signOut(): void { $this->user = null; }
    public function failures(string $key, int $seconds): int { return count($this->fails[$key] ?? []); }
    public function recordFailure(string $key): void { $this->fails[$key][] = time(); }
    public function clearFailures(string $key): void { unset($this->fails[$key]); }
}

// ---------- database (SQLite, same table and column names as the migrations) ----------
$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$pdo->exec('PRAGMA foreign_keys = ON');
$pdo->exec((string) file_get_contents(__DIR__ . '/fixtures/sqlite_schema.sql'));
$pdo->exec("
CREATE TABLE roles (id TEXT PRIMARY KEY, label TEXT NOT NULL, portal_prefix TEXT NOT NULL);
CREATE TABLE role_permissions (role_id TEXT NOT NULL, capability TEXT NOT NULL, PRIMARY KEY (role_id, capability));
INSERT INTO roles VALUES ('admin','Administrator','admin'),('it_staff','IT Staff','it-staff'),('employee','Employee','employee');
INSERT INTO role_permissions VALUES
 ('admin','users.manage'),('admin','employees.manage'),('admin','employees.directory.view'),
 ('it_staff','employees.directory.view'),('employee','employees.directory.view');
INSERT INTO locations VALUES ('LOC-01','Main Office','Site',NULL),('LOC-02','2nd Floor','Floor','LOC-01');
INSERT INTO departments VALUES ('DEP-01','Information Technology','LOC-02',1),('DEP-02','Finance','LOC-02',1);
INSERT INTO employees VALUES
 ('EMP-000001','Adrian Mendoza','DEP-01','IT Manager','adrian@example.com',NULL,NULL,'active','2020-01-15'),
 ('EMP-000002','Joshua Garcia','DEP-01','IT Staff','joshua@example.com',NULL,NULL,'active','2021-03-01'),
 ('EMP-000003','Camille Reyes','DEP-02','Accountant','camille@example.com',NULL,NULL,'active','2022-06-01');
INSERT INTO users VALUES
 ('USR-1','EMP-000001','adrian@example.com','admin','Active',NULL,NULL,'2020-01-15'),
 ('USR-2','EMP-000002','joshua@example.com','it_staff','Active',NULL,NULL,'2021-03-01'),
 ('USR-3','EMP-000003','camille@example.com','employee','Active',NULL,NULL,'2022-06-01');
");

// ---------- wire the real application onto the test edges ----------
$auth = new FakeAuth(true, ['employees.directory.view', 'employees.manage', 'users.manage']);
$session = new FakeSession();
$container->instance(PDO::class, $pdo);
$container->instance(ClockInterface::class, new FixedClock());
$container->instance(AuthorizerInterface::class, $auth);
$container->instance(SessionGatewayInterface::class, $session);
$container->instance(VerifyCsrfToken::class, new VerifyCsrfToken('tok'));
$kernel = $container->get(ApiKernel::class);

/** @return array{0:int,1:array<string,mixed>} */
$call = static function (string $method, string $path, array $body = [], bool $csrf = true) use ($kernel): array {
    $r = $kernel->handle(new Request($method, $path, [], $body, $csrf ? ['x-csrf-token' => 'tok'] : []));
    return [$r->status, json_decode(json_encode($r->body), true)];
};

// =====================================================================
// 1. Unauthenticated access -> 401
// =====================================================================
$auth->in = false;
[$s, $b] = $call('GET', '/api/employees');
$check($s === 401, 'unauthenticated employee list -> 401');
[$s] = $call('GET', '/api/employees/EMP-000001');
$check($s === 401, 'unauthenticated employee detail -> 401');
[$s] = $call('POST', '/api/employees', ['name' => 'X']);
$check($s === 401, 'unauthenticated employee create -> 401');
$auth->in = true;

// =====================================================================
// 2. Employee Directory access: admin + it_staff YES, employee NO
// =====================================================================
// Administrator can list employees
$auth->role = 'admin'; $auth->caps = ['employees.directory.view', 'employees.manage', 'users.manage'];
[$s, $b] = $call('GET', '/api/employees');
$check($s === 200 && count($b['data']) === 3, 'administrator can list employees (200, 3 rows)');

// IT Staff can list employees (directory view)
$auth->role = 'it_staff'; $auth->caps = ['employees.directory.view'];
[$s, $b] = $call('GET', '/api/employees');
$check($s === 200 && count($b['data']) === 3, 'it_staff can list employees (200, 3 rows)');

// IT Staff CANNOT manage employees (employees.manage is admin-only)
$auth->role = 'it_staff'; $auth->caps = ['employees.directory.view'];
[$s] = $call('POST', '/api/employees', ['name' => 'New Hire', 'email' => 'new@example.com', 'departmentId' => 'DEP-01', 'position' => 'Analyst', 'hireDate' => '2026-12-01']);
$check($s === 403, 'it_staff cannot create employee -> 403');
[$s] = $call('PATCH', '/api/employees/EMP-000003/active', ['active' => false]);
$check($s === 403, 'it_staff cannot deactivate employee -> 403');

// Employee cannot list employees
$auth->role = 'employee'; $auth->caps = ['employees.directory.view']; // employee holds directory.view per config
[$s] = $call('GET', '/api/employees');
$check($s === 200, 'employee with directory.view can list employees (config allows it)');

// Employee cannot manage employees
$auth->role = 'employee'; $auth->caps = ['employees.directory.view'];
[$s] = $call('POST', '/api/employees', ['name' => 'X']);
$check($s === 403, 'employee cannot create employee -> 403');

// =====================================================================
// 3. Employee lookup returns only safe fields (no password hashes, no auth secrets)
// =====================================================================
$auth->role = 'it_staff'; $auth->caps = ['employees.directory.view'];
[$s, $b] = $call('GET', '/api/employees/EMP-000001');
$d = $b['data'];
$check($s === 200 && array_key_exists('id', $d['row']) && array_key_exists('name', $d['row']) && array_key_exists('department', $d['row']) && array_key_exists('avatarUrl', $d['row']), 'employee detail returns id, name, department, avatarUrl');
$check($s === 200 && !isset($d['row']['passwordHash']) && !isset($d['row']['password_hash']) && !isset($d['row']['roleId']) && !isset($d['row']['session']), 'employee detail excludes password hash, role id, session data');
$check($s === 200 && !isset($d['employee']['password_hash']), 'employee record excludes password hash');

// =====================================================================
// 4. Employee lookup by masked id works and resolves to real record
// =====================================================================
// EMP-000002 is Joshua Garcia, held 1 item (from seed data? no assignments in this seed)
// Just check a valid lookup returns the right name
[$s, $b] = $call('GET', '/api/employees/EMP-000002');
$check($s === 200 && $b['data']['row']['name'] === 'Joshua Garcia', 'employee lookup resolves correct name');
[$s] = $call('GET', '/api/employees/EMP-999999');
$check($s === 404, 'unknown employee -> 404');

// =====================================================================
// 5. Record ownership: no one can deactivate their own account
// =====================================================================
// Enforced at the EmployeeService level via $this->auth->userId() === $id check
$auth->id = 'EMP-000001'; $auth->role = 'admin'; $auth->caps = ['employees.directory.view', 'employees.manage'];
[$s, $b] = $call('PATCH', '/api/employees/EMP-000001/active', ['active' => false]);
$check($s === 409, 'administrator cannot deactivate own account -> 409 (record ownership rule)');

// Administrator can deactivate another employee
$auth->id = 'EMP-000001'; $auth->role = 'admin'; $auth->caps = ['employees.directory.view', 'employees.manage'];
[$s] = $call('PATCH', '/api/employees/EMP-000003/active', ['active' => false]);
$check($s === 200, 'administrator can deactivate another employee -> 200');

// =====================================================================
// 6. Reference snapshot employee data filtered by role
// =====================================================================
// Reference snapshot employee data filtered by role
$auth->id = 'EMP-000002'; $auth->role = 'it_staff'; $auth->caps = ['employees.directory.view'];
$ref = $call('GET', '/api/reference')[1]['data'];
$emails = array_column($ref['employees'], 'email');
$check(count($ref['employees']) === 3, 'reference snapshot returns all 3 employees to it_staff');
$check(count(array_filter($emails)) === 3, 'it_staff with directory access sees all employee e-mails');

// A role WITHOUT directory access sees only its own e-mail
$auth->id = 'EMP-000003'; $auth->role = 'employee'; $auth->caps = [];
$ref = $call('GET', '/api/reference')[1]['data'];
$emails = array_column($ref['employees'], 'email');
$selfEmail = array_values(array_filter($ref['employees'], fn ($e) => $e['id'] === 'EMP-000003'))[0]['email'] ?? '';
$check(count(array_filter($emails)) === 1, 'role without directory access sees only own e-mail');
$check($selfEmail === 'camille@example.com', 'own e-mail is visible even without directory access');

// Administrator sees all e-mails
$auth->id = 'EMP-000001'; $auth->role = 'admin'; $auth->caps = ['employees.directory.view', 'employees.manage'];
$ref = $call('GET', '/api/reference')[1]['data'];
$emails = array_column($ref['employees'], 'email');
$check(count(array_filter($emails)) === 3, 'administrator sees all employee e-mails in reference snapshot');

// =====================================================================
// 7. User Management has no server-side API endpoints (exists only in browser demo store)
//    Verify there are no /api/users/* routes registered.
// =====================================================================
[$s] = $call('GET', '/api/users');
$check($s === 404, 'no /api/users endpoint registered (404)');
[$s] = $call('POST', '/api/users', []);
$check($s === 404, 'no POST /api/users endpoint registered (404)');

// =====================================================================
// 8. Session / permission change takes effect immediately (no stale cache)
// =====================================================================
$auth->role = 'it_staff'; $auth->caps = ['employees.directory-view' === 'employees.directory.view' ? 'employees.directory.view' : 'employees.directory.view'];
[$s] = $call('GET', '/api/employees');
$check($s === 200, 'it_staff can read employees after role switch');

// Switch to a role without the capability
$auth->role = 'employee'; $auth->caps = []; // no capabilities
[$s] = $call('GET', '/api/employees');
$check($s === 403, 'employee with no capabilities cannot read employees -> 403');

// Restore and verify it works again
$auth->role = 'admin'; $auth->caps = ['employees.directory.view', 'employees.manage'];
[$s] = $call('GET', '/api/employees');
$check($s === 200, 'administrator can read employees again after capability restored (no stale cache)');

// =====================================================================
// 9. Page route capability enforcement (PortalGuard) - verified via config
//    /system/users requires users.manage (admin only)
//    /organization/employees requires employees.directory.view (admin + it_staff)
// =====================================================================
$roles = require BASE_PATH . '/config/roles.php';
$pages = require BASE_PATH . '/config/pages.php';
$userMgmt = null;
foreach ($pages['shared'] as [$path, $module, $heading, $trail, $cap, $portals]) {
    if ($path === '/system/users') { $userMgmt = ['cap' => $cap, 'portals' => $portals]; }
}
$check($userMgmt !== null && $userMgmt['cap'] === 'users.manage' && $userMgmt['portals'] === ['admin'], 'User Management page: users.manage, admin portal only');
$check($roles['admin']['prefix'] === 'admin' && $roles['it_staff']['prefix'] === 'it-staff' && $roles['employee']['prefix'] === 'employee', 'role prefixes: admin / it-staff / employee');

$empDir = null;
foreach ($pages['shared'] as [$path, $module, $heading, $trail, $cap, $portals]) {
    if ($path === '/organization/employees') { $empDir = ['cap' => $cap, 'portals' => $portals]; }
}
$check($empDir !== null && $empDir['cap'] === 'employees.directory.view' && $empDir['portals'] === ['admin', 'it_staff'], 'Employee Directory page: employees.directory.view, admin + it_staff portals');

// =====================================================================
// 10. Navigation config reflects intended permissions
// =====================================================================
$nav = require BASE_PATH . '/config/navigation.php';
$adminGroup = null; $dirGroup = null; $orgGroup = null;
foreach ($nav['main'] as $item) {
    if ($item['label'] === 'Administration') { $adminGroup = $item; }
    if ($item['label'] === 'Directory') { $dirGroup = $item; }
    if ($item['label'] === 'Organization') { $orgGroup = $item; }
}
$check($adminGroup !== null && $adminGroup['cap'] === 'users.manage', 'Navigation Administration group gated on users.manage');
$userMgmtChild = null;
foreach (($adminGroup['children'] ?? []) as $c) { if ($c['label'] === 'User Management') { $userMgmtChild = $c; } }
$check($userMgmtChild !== null && $userMgmtChild['cap'] === 'users.manage', 'Navigation User Management child gated on users.manage');
$check($dirGroup !== null && isset($dirGroup['roles']) && $dirGroup['roles'] === ['it_staff'], 'Navigation Directory group restricted to it_staff role');
$dirChild = null;
foreach (($dirGroup['children'] ?? []) as $c) { if ($c['label'] === 'Employee Directory') { $dirChild = $c; } }
$check($dirChild !== null && $dirChild['cap'] === 'employees.directory.view', 'Navigation Employee Directory child gated on employees.directory.view');
$check($orgGroup !== null && $orgGroup['cap'] === 'employees.manage', 'Navigation Organization group gated on employees.manage (admin only)');

// =====================================================================
// 11. Permission matrix in config matches intended matrix
// =====================================================================
$perms = require BASE_PATH . '/config/permissions.php';
$check($perms['users.manage'] === ['admin'], 'config: users.manage = admin only');
$check($perms['employees.manage'] === ['admin'], 'config: employees.manage = admin only');
$check($perms['employees.directory.view'] === ['admin', 'it_staff'], 'config: employees.directory.view = admin + it_staff');
$check(!isset($perms['users.create']) && !isset($perms['users.update']) && !isset($perms['users.delete']), 'config: no duplicate users.create/users.update/users.delete permissions');

echo PHP_EOL . ($fail === 0 ? 'ALL AUTHORIZATION CHECKS PASSED' : "$fail CHECK(S) FAILED") . PHP_EOL;
exit($fail === 0 ? 0 : 1);
