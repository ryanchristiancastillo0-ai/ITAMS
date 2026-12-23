<?php
declare(strict_types=1);

/**
 * php tests/verify_avatar.php
 * Offline checks for the reusable avatar component, URL validation, employee API avatar fields,
 * and the EmployeeAvatarSeeder rules (admin exclusion, deterministic assignment, idempotency, demo-only).
 */
define('BASE_PATH', dirname(__DIR__));
ini_set('error_log', sys_get_temp_dir() . '/itams-verify-avatar.log');
require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/Core/View.php';
require BASE_PATH . '/app/autoload.php';

use Itams\Contracts\AuthorizerInterface;
use Itams\Database\Env;
use Itams\Database\Seeders\EmployeeAvatarSeeder;
use Itams\Http\ApiKernel;
use Itams\Http\Middleware\VerifyCsrfToken;
use Itams\Http\Request;
use Itams\Infrastructure\NativePasswordHasher;
use Itams\Services\AuthService;

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) { $fail++; }
};
final class FakeAuth implements AuthorizerInterface
{
    public function __construct(public bool $in = true, public array $caps = [], public string $id = 'EMP-000001', public string $role = 'admin') {}
    public function isAuthenticated(): bool { return $this->in; }
    public function can(string $c): bool { return $this->in && in_array($c, $this->caps, true); }
    public function authorize(string $c): void {}
    public function userId(): string { return $this->in ? $this->id : ''; }
    public function userName(): string { return $this->in ? 'Test Admin' : ''; }
    public function roleId(): string { return $this->in ? $this->role : ''; }
    public function roleLabel(): string { return 'Administrator'; }
    public function portalPrefix(): string { return 'admin'; }
}

// ---------- A. Placeholder assets + CSS ----------
$lightSvg = BASE_PATH . '/public/assets/images/placeholders/avatar-default.svg';
$darkSvg = BASE_PATH . '/public/assets/images/placeholders/avatar-default-dark.svg';
$css = (string) @file_get_contents(BASE_PATH . '/public/assets/css/avatar.css');
$light = (string) @file_get_contents($lightSvg);
$dark = (string) @file_get_contents($darkSvg);
$check(is_file($lightSvg) && str_contains($light, '<svg') && str_contains($light, '<circle') && str_contains($light, '<path')
    && !preg_match('/>[A-Za-z0-9 ]{1,}</', strip_tags($light, '<svg>')) && stripos($light, 'gradient') === false
    && stripos($light, 'text') === false, 'local light silhouette placeholder SVG exists with clean shapes and no initials/text');
$check(is_file($darkSvg) && str_contains($dark, '<svg') && str_contains($dark, '#2a3544') && str_contains($dark, 'svg'), 'local dark-theme silhouette placeholder SVG exists');
foreach (['24px', '28px', '36px', '44px', '56px', '72px', '96px'] as $px) {
    $check(str_contains($css, $px), 'avatar.css defines size variant ' . $px);
}
$check(str_contains($css, 'border-radius: 50%') && str_contains($css, 'object-fit: cover') && str_contains($css, 'object-position: center')
    && str_contains($css, '[data-bs-theme="dark"] .avatar') && str_contains($css, 'avatar-default-dark.svg')
    && str_contains($css, '.avatar__img[hidden]'), 'avatar.css: circle, cover/crop, dark variant, failed-image hiding');
$layoutView = (string) file_get_contents(BASE_PATH . '/app/Views/layouts/app.php');
$check(str_contains($layoutView, "asset('css/avatar.css')"), 'application layout loads the shared avatar stylesheet');

// ---------- B. PHP component / URL validation ----------
$check(avatar_url_is_valid('https://randomuser.me/api/portraits/men/32.jpg'), 'valid HTTPS URL accepted');
$check(avatar_url_is_valid('/assets/images/placeholders/avatar-default.svg') && avatar_url_is_valid('/uploads/photo.jpg'), 'trusted local absolute paths accepted');
foreach ([null, '', '   ', 'null', 'undefined', '/null', '/undefined', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'http://randomuser.me/x.jpg', '//evil.test/x.jpg', '/assets/../secret.png', 'https://random user.me/a.jpg', 'https://'] as $bad) {
    $check(!avatar_url_is_valid($bad), 'invalid avatar URL rejected: ' . json_encode($bad));
}
$html = renderAvatar('https://randomuser.me/api/portraits/men/32.jpg', 'Joshua "JG" Garcia', 'md');
$check(str_contains($html, 'class="avatar avatar--md"') && str_contains($html, 'role="img" aria-label="Joshua &quot;JG&quot; Garcia profile picture"')
    && str_contains($html, 'src="https://randomuser.me/api/portraits/men/32.jpg"') && str_contains($html, 'alt=""')
    && str_contains($html, 'width="36" height="36"') && str_contains($html, 'loading="lazy"') && str_contains($html, 'decoding="async"')
    && str_contains($html, 'referrerpolicy="no-referrer"') && str_contains($html, 'onerror='), 'renderAvatar outputs accessible lazy-loaded image with no-referrer and failure fallback');
$htmlEager = renderAvatar('https://randomuser.me/api/portraits/women/44.jpg', 'Camille Reyes', 'xl', 'extra', true);
$check(str_contains($htmlEager, 'avatar--xl') && str_contains($htmlEager, 'width="56" height="56"') && str_contains($htmlEager, 'loading="eager"')
    && str_contains($htmlEager, ' extra"'), 'size, extra class and eager loading options work');
foreach ([null, '', '   ', 'undefined', '/null', '/undefined', 'javascript:alert(1)', 'http://insecure.test/a.jpg', 'https://broken.test/x.jpg', null] as $i => $bad) {
    $out = renderAvatar($bad, 'Camille Reyes', 'md');
    $label = 'renderAvatar fallback for invalid input #' . $i . ' (' . json_encode($bad) . ')';
    if (in_array($bad, ['https://broken.test/x.jpg'], true)) {
        // A valid URL is rendered and the global error listener/inline handler swaps to the silhouette if it fails.
        $check(str_contains($out, '<img class="avatar__img"') && str_contains($out, 'onerror='), 'valid but slow/broken URL renders image with automatic silhouette fallback');
    } else {
        $check(!str_contains($out, '<img') && str_contains($out, 'class="avatar avatar--md"') && str_contains($out, 'role="img" aria-label="Camille Reyes profile picture"'),
            $label . ' renders placeholder only (no img, no /undefined or /null request)');
    }
}
$check(!str_contains(renderAvatar(null, 'No Picture', '3xl'), 'aria-hidden') && str_contains(renderAvatar(null, 'No Picture', '3xl'), 'aria-label="No Picture profile picture"'),
    'placeholder with a display name keeps accessible label');
$unknownSize = renderAvatar(null, 'X', 'huge');
$check(str_contains($unknownSize, 'avatar--md'), 'unknown size falls back to md');
ob_start();
View::component('avatar', ['url' => 'https://randomuser.me/api/portraits/men/1.jpg', 'name' => 'Test User', 'size' => 'lg']);
$componentHtml = (string) ob_get_clean();
$check(str_contains($componentHtml, 'avatar--lg') && str_contains($componentHtml, 'men/1.jpg'), 'app/Views/components/avatar.php renders through the shared component');

// ---------- C. Employee API / reference / auth identity ----------
$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$pdo->exec('PRAGMA foreign_keys = ON');
$pdo->exec((string) file_get_contents(__DIR__ . '/fixtures/sqlite_schema.sql'));
$pdo->exec("INSERT INTO locations VALUES ('LOC-01','Main Office','Site',NULL)");
$pdo->exec("INSERT INTO departments VALUES ('DEP-01','Information Technology','LOC-01',1)");
$staffAvatar = 'https://randomuser.me/api/portraits/women/44.jpg';
$empAvatar = 'https://randomuser.me/api/portraits/men/11.jpg';
$pdo->exec("INSERT INTO employees (id,name,department_id,position,email,avatar_url,phone,status,hire_date) VALUES
 ('EMP-000001','Adrian Mendoza','DEP-01','IT Manager','admin@gmail.com',NULL,NULL,'active','2020-01-15'),
 ('EMP-000002','Joshua Garcia','DEP-01','IT Staff','itstaff@gmail.com','$staffAvatar',NULL,'active','2021-03-01'),
 ('EMP-000003','Camille Reyes','DEP-01','Accountant','employee1@gmail.com','$empAvatar',NULL,'active','2022-06-01'),
 ('EMP-000004','Hannah Villanueva','DEP-01','Finance Analyst','hannah.villanueva@example.com',NULL,NULL,'active','2024-09-23'),
 ('EMP-999999','Non Demo Person','DEP-01','Contractor','contractor@real.test',NULL,NULL,'active','2024-01-01')");
$hasher = new NativePasswordHasher();
$hash = $hasher->hash('correct horse');
$pdo->exec("INSERT INTO users (id, employee_id, email, role_id, status, password_hash, last_login_at, created_at) VALUES
 ('USR-1','EMP-000001','admin@gmail.com','admin','Active','$hash','2026-12-20','2020-01-15'),
 ('USR-2','EMP-000002','itstaff@gmail.com','it_staff','Active','$hash','2026-12-20','2021-03-01'),
 ('USR-3','EMP-000003','employee1@gmail.com','employee','Active','$hash','2026-12-20','2022-06-01'),
 ('USR-4','EMP-000004','hannah.villanueva@example.com','employee','Active','$hash','2026-12-20','2024-09-23'),
 ('USR-5','EMP-999999','contractor@real.test','employee','Active','$hash','2026-12-20','2024-01-01')");

$container = require BASE_PATH . '/app/bootstrap.php';
$auth = new FakeAuth(true, ['employees.directory.view', 'employees.manage', 'locations.manage', 'products.manage', 'suppliers.manage', 'departments.manage'], 'EMP-000001', 'admin');
$container->instance(PDO::class, $pdo);
$container->instance(AuthorizerInterface::class, $auth);
$container->instance(VerifyCsrfToken::class, new VerifyCsrfToken('tok'));
$kernel = $container->get(ApiKernel::class);
$call = static function (string $method, string $path, array $body = []) use ($kernel): array {
    $r = $kernel->handle(new Request($method, $path, [], $body, ['x-csrf-token' => 'tok']));
    return [$r->status, json_decode(json_encode($r->body), true)];
};
[$s, $b] = $call('GET', '/api/employees');
$byId = array_column($b['data'], null, 'id');
$check($s === 200 && $byId['EMP-000002']['avatarUrl'] === $staffAvatar && $byId['EMP-000003']['avatarUrl'] === $empAvatar
    && $byId['EMP-000001']['avatarUrl'] === null && $byId['EMP-000004']['avatarUrl'] === null,
    'GET /api/employees includes avatarUrl (real URLs for eligible staff/employee, null for admin/new employees)');
$check(!str_contains(json_encode($b['data']), 'avatar-default.svg') && !str_contains(json_encode($b['data']), 'randomuser.me/api/portraits/men/../'), 'API returns database avatar URLs only (never placeholder URLs generated at runtime)');
[$s, $b] = $call('GET', '/api/employees/EMP-000002');
$check($s === 200 && $b['data']['row']['avatarUrl'] === $staffAvatar && $b['data']['employee']['avatarUrl'] === $staffAvatar, 'employee detail API carries the same avatar on row and employee');
[$s, $b] = $call('GET', '/api/reference');
$ref = array_column($b['data']['employees'], null, 'id');
$check($s === 200 && $ref['EMP-000002']['avatarUrl'] === $staffAvatar && $ref['EMP-000003']['avatarUrl'] === $empAvatar && $ref['EMP-000001']['avatarUrl'] === null,
    'reference snapshot (used by demo-backed pages) includes employee avatarUrl');
[$s, $b] = $call('PUT', '/api/employees/EMP-000002', ['name' => 'Joshua Garcia', 'email' => 'itstaff@gmail.com', 'departmentId' => 'DEP-01', 'position' => 'Senior IT Staff', 'hireDate' => '2021-03-01']);
$check($s === 200 && (string) $pdo->query("SELECT avatar_url FROM employees WHERE id='EMP-000002'")->fetchColumn() === $staffAvatar, 'editing an employee preserves the existing avatar');
$users = $container->get(\Itams\Contracts\UserRepositoryInterface::class);
$u = $users->findByEmail('itstaff@gmail.com');
if (session_status() !== PHP_SESSION_ACTIVE) { @session_start(); }
$identity = $container->get(AuthService::class)->login('itstaff@gmail.com', 'correct horse', '127.0.0.1');
$check(($u['avatarUrl'] ?? null) === $staffAvatar && ($identity['avatarUrl'] ?? null) === $staffAvatar, 'user lookup and sign-in session identity include the employee avatarUrl');

// ---------- D. EmployeeAvatarSeeder rules (SQLite) ----------
$tmpEnv = tempnam(sys_get_temp_dir(), 'itams-env-');
file_put_contents($tmpEnv, "APP_ENV=local\n");
$env = Env::load($tmpEnv);
// reset the two eligible demo records so the seeder has work to do, then verify all eligibility rules.
$pdo->exec("UPDATE employees SET avatar_url = NULL WHERE id IN ('EMP-000002','EMP-000003')");
$pdo->exec("UPDATE employees SET avatar_url = 'https://example.test/custom-upload.jpg' WHERE id = 'EMP-000004'");
$countsBefore = ['employees' => (int) $pdo->query('SELECT COUNT(*) FROM employees')->fetchColumn(), 'users' => (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn()];
$seeder = new EmployeeAvatarSeeder($pdo, $env);
$result = $seeder->run();
$rows = array_column($pdo->query('SELECT id, avatar_url FROM employees')->fetchAll(), 'avatar_url', 'id');
$check(($result['employee_avatars'] ?? -1) === 2, 'seeder assigns avatars only to eligible demo staff/employee records missing one (2 expected here)');
$check($rows['EMP-000001'] === null && $rows['EMP-999999'] === null, 'administrator and non-demo employee receive no dummy avatar');
$check($rows['EMP-000002'] === 'https://randomuser.me/api/portraits/women/44.jpg' && $rows['EMP-000003'] === 'https://randomuser.me/api/portraits/men/11.jpg',
    'assignment is deterministic by stable employee id (pool index) and distinct');
$check($rows['EMP-000004'] === 'https://example.test/custom-upload.jpg', 'existing valid avatar is preserved (never overwritten)');
$check((int) $pdo->query('SELECT COUNT(*) FROM employees')->fetchColumn() === $countsBefore['employees']
    && (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() === $countsBefore['users'], 'seeder creates no users or employees');
$again = $seeder->run();
$rows2 = array_column($pdo->query('SELECT id, avatar_url FROM employees')->fetchAll(), 'avatar_url', 'id');
$check(($again['employee_avatars'] ?? -1) === 0 && $rows2 === $rows, 'seeder is idempotent: second run changes nothing and preserves all avatars');
$prodFile = tempnam(sys_get_temp_dir(), 'itams-env-');
file_put_contents($prodFile, "APP_ENV=production\n");
$prodBlocked = false;
try { (new EmployeeAvatarSeeder($pdo, Env::load($prodFile)))->run(); } catch (RuntimeException $e) { $prodBlocked = true; }
$check($prodBlocked && array_column($pdo->query('SELECT id, avatar_url FROM employees')->fetchAll(), 'avatar_url', 'id') === $rows2, 'seeder refuses to run while APP_ENV=production');
@unlink($tmpEnv);
@unlink($prodFile);

echo PHP_EOL . ($fail === 0 ? 'ALL AVATAR CHECKS PASSED' : "$fail CHECK(S) FAILED") . PHP_EOL;
exit($fail === 0 ? 0 : 1);
