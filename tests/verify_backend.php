<?php
declare(strict_types=1);

/**
 * php tests/verify_backend.php
 * Runs the REAL container, API router, middleware, controllers, services and PDO repositories end to end against an in-memory
 * SQLite database. Only the connection, clock, session and signed-in user are replaced. SQLite is not MySQL: this proves the
 * application logic and the portable SQL, not the MySQL migrations (run those with bin/migrate.php).
 */
define('BASE_PATH', dirname(__DIR__));
ini_set('error_log', sys_get_temp_dir() . '/itams-verify-backend.log'); // the 500 test logs an expected exception
require BASE_PATH . '/app/Core/helpers.php';

use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\SessionGatewayInterface;
use Itams\Exceptions\AuthenticationException;
use Itams\Exceptions\ForbiddenException;
use Itams\Exceptions\ThrottledException;
use Itams\Http\ApiKernel;
use Itams\Http\Middleware\VerifyCsrfToken;
use Itams\Http\Request;
use Itams\Infrastructure\NativePasswordHasher;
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
    /** @param list<string> $caps */
    public function __construct(public bool $in = true, public array $caps = [], public string $id = 'EMP-000001', public string $role = 'admin') {}
    public function isAuthenticated(): bool { return $this->in; }
    public function can(string $c): bool { return $this->in && in_array($c, $this->caps, true); }
    public function authorize(string $c): void { if (!$this->can($c)) { throw new ForbiddenException(); } }
    public function userId(): string { return $this->in ? $this->id : ''; }
    public function userName(): string { return $this->in ? 'Test Admin' : ''; }
    public function roleId(): string { return $this->role; }
    public function roleLabel(): string { return 'Administrator'; }
    public function portalPrefix(): string { return 'admin'; }
}
final class FixedClock implements ClockInterface
{
    public function now(): DateTimeImmutable { return new DateTimeImmutable('2026-12-20 09:30:00'); }
    public function today(): string { return '2026-12-20'; }
}
final class FakeSession implements SessionGatewayInterface
{
    /** @var array<string,mixed>|null */
    public ?array $user = null;
    /** @var array<string,list<int>> */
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
INSERT INTO locations VALUES ('LOC-01','Main Office','Site',NULL),('LOC-02','2nd Floor','Floor','LOC-01'),('LOC-03','IT Storage','Storage area','LOC-01'),('LOC-04','Server Room','Room','LOC-02');
INSERT INTO departments VALUES ('DEP-01','Information Technology','LOC-02',1),('DEP-02','Finance','LOC-02',1);
INSERT INTO employees VALUES
 ('EMP-000001','Adrian Mendoza','DEP-01','IT Manager','adrian@example.com',NULL,NULL,'active','2020-01-15'),
 ('EMP-000002','Joshua Garcia','DEP-01','IT Staff','joshua@example.com',NULL,NULL,'active','2021-03-01'),
 ('EMP-000003','Camille Reyes','DEP-02','Accountant','camille@example.com',NULL,NULL,'active','2022-06-01'),
 ('EMP-000004','Leaver Lee','DEP-02','Clerk','leaver@example.com',NULL,NULL,'inactive','2019-02-02');
INSERT INTO categories VALUES ('CAT-01','Laptops','individual',1),('CAT-02','Paper','quantity',1),('CAT-03','Legacy','individual',0);
INSERT INTO suppliers VALUES ('SUP-01','Acme Supply','Pat','pat@acme.test','0917',1);
INSERT INTO products VALUES ('PRD-001','ThinkPad T14','Lenovo','T14','CAT-01','individual','Unit',45000,36,0,'{\"RAM\":\"16 GB\"}',1,1,NULL),
 ('PRD-002','A4 Paper','Hammer','','CAT-02','quantity','Ream',250,0,20,'{}',0,1,NULL);
INSERT INTO assets VALUES ('AST-000001','PRD-001','SN1','DEP-01','Assigned','SUP-01','LOC-02'),('AST-000002','PRD-001','SN2','DEP-02','Assigned','SUP-01','LOC-02'),('AST-000003','PRD-001','SN3','DEP-02','Assigned',NULL,'LOC-03');
INSERT INTO assignments VALUES
 ('ASG-1','AST-000001','employee','EMP-000002',NULL,'permanent','2025-01-01',NULL,1,'active',NULL),
 ('ASG-2','AST-000002','employee','EMP-000003',NULL,'loan','2026-11-01','2026-12-01',1,'active',NULL),
 ('ASG-3','AST-000003','department','DEP-02','EMP-000003','permanent','2025-05-01',NULL,1,'active',NULL),
 ('ASG-4','AST-000003','employee','EMP-000003',NULL,'permanent','2024-01-01',NULL,1,'closed','2024-12-01');
INSERT INTO supply_balances VALUES ('PRD-002','LOC-03',40);
INSERT INTO stock_movements VALUES ('MOV-1','PRD-002','LOC-03',40);
INSERT INTO clearances VALUES ('CLR-1','EMP-000003','Resignation','2027-01-31','In Progress');
INSERT INTO incidents VALUES ('INC-1','AST-000001','EMP-000003');
");
$hasher = new NativePasswordHasher();
$ins = $pdo->prepare('INSERT INTO users VALUES (?,?,?,?,?,?,NULL,?)');
$ins->execute(['USR-1', 'EMP-000001', 'adrian@example.com', 'admin', 'Active', $hasher->hash('correct horse'), '2020-01-15']);
$ins->execute(['USR-2', 'EMP-000002', 'joshua@example.com', 'it_staff', 'Active', null, '2021-03-01']);
$ins->execute(['USR-3', 'EMP-000004', 'leaver@example.com', 'employee', 'Active', $hasher->hash('correct horse'), '2019-02-02']);

// ---------- wire the real application onto the test edges ----------
$auth = new FakeAuth(true, ['departments.manage', 'locations.manage', 'products.manage', 'suppliers.manage', 'employees.manage', 'employees.directory.view', 'users.manage']);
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
$count = static fn (string $sql): int => (int) $pdo->query($sql)->fetchColumn();

// ---------- request pipeline ----------
$auth->in = false;
$check($call('GET', '/api/departments')[0] === 401, 'signed-out request -> 401');
$auth->in = true;
$check($call('POST', '/api/departments', ['name' => 'X'], false)[0] === 419, 'write without CSRF token -> 419');
$check($call('GET', '/api/nope')[0] === 404, 'unknown endpoint -> 404 JSON');
$check($call('DELETE', '/api/departments/DEP-01')[0] === 405, 'wrong method -> 405');

// ---------- departments ----------
[$s, $b] = $call('GET', '/api/departments');
$it = array_values(array_filter($b['data'], fn ($d) => $d['id'] === 'DEP-01'))[0];
$check($s === 200 && count($b['data']) === 2 && $it['floor'] === '2nd Floor' && $it['employees'] === 2 && $it['held'] === 1, 'department list: floor name, employee and held counts come from the database');
$fin = array_values(array_filter($b['data'], fn ($d) => $d['id'] === 'DEP-02'))[0];
$check($fin['shared'] === 1 && $fin['assets'] === 2 && $fin['held'] === 2 && $fin['totalEmployees'] === 2 && $fin['employees'] === 1, 'department list: shared items and assets counted correctly');
[$s, $b] = $call('POST', '/api/departments', ['name' => '  Legal   Affairs ', 'floorId' => 'LOC-02']);
$check($s === 201 && $b['data']['id'] === 'DEP-03', 'create department -> 201 with next id DEP-03 (continues after existing rows)');
$check($count("SELECT COUNT(*) FROM audit_logs WHERE action='Department added' AND actor_id='EMP-000001' AND actor_name='Test Admin' AND occurred_at='2026-12-20 09:30:00'") === 1, 'create wrote an audit entry attributed to the signed-in user');
[$s, $b] = $call('POST', '/api/departments', ['name' => 'legal affairs']);
$check($s === 422 && isset($b['fields']['name']), 'duplicate name (any case, extra spaces) -> 422 with field message');
$check($call('POST', '/api/departments', ['name' => 'Ops', 'floorId' => 'LOC-03'])[0] === 422, 'a storage area is not accepted as a floor -> 422');
$check($call('POST', '/api/departments', ['name' => 'A'])[0] === 422, 'one-letter name -> 422');
$check($call('PUT', '/api/departments/DEP-03', ['name' => 'Legal'])[0] === 200 && $count("SELECT COUNT(*) FROM departments WHERE name='Legal' AND floor_id='LOC-02'") === 1, 'rename keeps the floor when none is sent');
$check($call('PUT', '/api/departments/DEP-99', ['name' => 'Zed'])[0] === 404, 'update unknown id -> 404');
[$s, $b] = $call('PATCH', '/api/departments/DEP-01/active', ['active' => false]);
$check($s === 409 && str_contains($b['error'], '2 active employees'), 'cannot deactivate a department with active employees -> 409 with count');
$check($call('PATCH', '/api/departments/DEP-03/active', ['active' => false])[0] === 200 && $count("SELECT is_active FROM departments WHERE id='DEP-03'") === 0, 'empty department can be deactivated');
$check($call('GET', '/api/departments/form')[1]['data']['floors'][0]['id'] === 'LOC-02', 'department form lists floors');

// ---------- locations ----------
[$s, $b] = $call('GET', '/api/locations');
$ids = array_column($b['data'], 'id');
$check($ids === ['LOC-01', 'LOC-02', 'LOC-04', 'LOC-03'] && $b['data'][2]['depth'] === 2 && $b['data'][0]['children'] === 2, 'locations come back in hierarchy order with depth and child counts');
$check($b['data'][1]['departments'] === ['Information Technology', 'Finance', 'Legal'] && $b['data'][3]['supplyUnits'] === 40, 'location rows carry departments and supply units');
$check($call('POST', '/api/locations', ['name' => 'Annex', 'type' => 'Site'])[1]['data']['id'] === 'LOC-05', 'create site -> LOC-05');
$check($call('POST', '/api/locations', ['name' => 'Room 9', 'type' => 'Room'])[0] === 422, 'a room without a parent -> 422');
$check($call('PUT', '/api/locations/LOC-01', ['name' => 'Main Office', 'type' => 'Floor', 'parentId' => 'LOC-04'])[0] === 422, 'a location cannot move inside its own descendant -> 422');
[$s, $b] = $call('PUT', '/api/locations/LOC-03', ['name' => 'IT Storage', 'type' => 'Room', 'parentId' => 'LOC-01']);
$check($s === 422 && isset($b['fields']['type']), 'a storage area that holds stock cannot change type -> 422');
$check($call('DELETE', '/api/locations/LOC-01')[0] === 409, 'delete a location that contains others -> 409');
$check($call('DELETE', '/api/locations/LOC-04')[0] === 200 && $count("SELECT COUNT(*) FROM locations WHERE id='LOC-04'") === 0, 'delete an unused room works');
[$s, $b] = $call('DELETE', '/api/locations/LOC-03');
$check($s === 409 && str_contains($b['error'], 'used by existing records') && $count("SELECT COUNT(*) FROM locations WHERE id='LOC-03'") === 1, 'delete a location that stock/assets use is refused by the database -> 409, row kept');
$check($call('DELETE', '/api/locations/LOC-02')[0] === 409, 'delete a floor still used by departments -> 409');

// ---------- categories ----------
$check($call('GET', '/api/categories')[1]['data'][0]['products'] === 1, 'category list counts products');
[$s, $b] = $call('PUT', '/api/categories/CAT-01', ['name' => 'Laptops', 'tracking' => 'quantity']);
$check($s === 422 && isset($b['fields']['tracking']), 'category tracking cannot change while products use it -> 422');
$check($call('POST', '/api/categories', ['name' => 'laptops', 'tracking' => 'individual'])[0] === 422, 'duplicate category name -> 422');
$check($call('POST', '/api/categories', ['name' => 'Monitors', 'tracking' => 'individual'])[1]['data']['id'] === 'CAT-04', 'create category -> CAT-04');
$check($call('POST', '/api/categories', ['name' => 'Bad', 'tracking' => 'other'])[0] === 422, 'invalid tracking value -> 422');
$check($call('PATCH', '/api/categories/CAT-01/active', ['active' => false])[0] === 409, 'cannot deactivate a category with active products -> 409');
$check($call('PATCH', '/api/categories/CAT-04/active', ['active' => false])[0] === 200, 'unused category can be deactivated');

// ---------- suppliers ----------
$check($call('POST', '/api/suppliers', ['name' => 'Acme Supply'])[0] === 422, 'duplicate supplier -> 422');
$check($call('POST', '/api/suppliers', ['name' => 'Bolt Co', 'email' => 'not-an-email'])[1]['fields']['email'] !== null, 'bad supplier e-mail -> field error');
[$s, $b] = $call('POST', '/api/suppliers', ['name' => 'Bolt Co', 'contactPerson' => 'Sam', 'email' => 'Sam@Bolt.test', 'phone' => '0918']);
$check($s === 201 && $b['data']['id'] === 'SUP-02' && $count("SELECT COUNT(*) FROM suppliers WHERE email='sam@bolt.test'") === 1, 'create supplier -> SUP-02, e-mail normalised');
$check($call('GET', '/api/suppliers')[1]['data'][0]['units'] === 2, 'supplier list counts units bought');

// ---------- products ----------
[$s, $b] = $call('GET', '/api/products');
$check($b['data'][0]['onHand'] === 3 && $b['data'][0]['locked'] === true && $b['data'][1]['onHand'] === 40 && $b['data'][0]['raw']['specs']['RAM'] === '16 GB' && $b['data'][0]['category'] === 'Laptops', 'product list: on-hand, locked flag, category name, specs');
[$s, $b] = $call('POST', '/api/products', ['name' => 'Dell 24 Monitor', 'brand' => 'Dell', 'categoryId' => 'CAT-01', 'unitCost' => 9000, 'warrantyMonths' => 24, 'specs' => ['Size' => '24"'], 'dataBearing' => false]);
$check($s === 201 && $b['data']['id'] === 'PRD-003', 'create product -> PRD-003');
$check($call('POST', '/api/products', ['name' => 'dell 24 monitor', 'categoryId' => 'CAT-01'])[0] === 422, 'duplicate product name -> 422');
$check($call('POST', '/api/products', ['name' => 'Old Thing', 'categoryId' => 'CAT-03'])[1]['fields']['categoryId'] !== null, 'inactive category rejected -> 422');
$check($call('POST', '/api/products', ['name' => 'Free Item', 'categoryId' => 'CAT-01', 'unitCost' => -5])[1]['fields']['unitCost'] !== null, 'negative cost -> 422');
$check($call('PUT', '/api/products/PRD-001', ['name' => 'ThinkPad T14', 'categoryId' => 'CAT-02', 'unit' => 'Box'])[0] === 422, 'tracking type cannot change once inventory exists -> 422');
$check($call('PUT', '/api/products/PRD-003', ['name' => 'Dell 27 Monitor', 'categoryId' => 'CAT-02', 'unit' => 'Box', 'minStock' => 5])[0] === 200 && $count("SELECT COUNT(*) FROM products WHERE id='PRD-003' AND tracking='quantity' AND min_stock=5 AND unit='Box'") === 1, 'product without inventory can move to a quantity category');
$check($call('PATCH', '/api/products/PRD-003/active', ['active' => false])[0] === 200 && $count("SELECT is_active FROM products WHERE id='PRD-003'") === 0, 'deactivate product');

// ---------- employees ----------
[$s, $b] = $call('GET', '/api/employees');
$camille = array_values(array_filter($b['data'], fn ($e) => $e['id'] === 'EMP-000003'))[0];
$check($s === 200 && $camille['held'] === 1 && $camille['contactFor'] === 1 && $camille['clearance'] === 'CLR-1' && $camille['department'] === 'Finance' && $camille['status'] === 'Active', 'employee list: held, contact-for, clearance and department');
$check($call('GET', '/api/employees/summary')[1]['data'] === ['total' => 4, 'active' => 3, 'inactive' => 1, 'holders' => 2, 'inactiveHolding' => 0, 'clearing' => 1], 'employee summary counts');
[$s, $b] = $call('GET', '/api/employees/EMP-000003');
$d = $b['data'];
$check($s === 200 && count($d['equipment']) === 1 && $d['equipment'][0]['status'] === 'Overdue' && count($d['history']) === 1 && $d['history'][0]['status'] === 'Returned' && count($d['shared']) === 1 && $d['incidents'] === 1 && count($d['clearances']) === 1, 'employee detail: equipment (overdue loan), history, shared items, clearances, incidents');
$check($call('GET', '/api/employees/EMP-999999')[0] === 404, 'unknown employee -> 404');
[$s, $b] = $call('POST', '/api/employees', ['name' => 'New Hire', 'email' => 'New.Hire@Example.com', 'departmentId' => 'DEP-01', 'position' => 'Analyst', 'hireDate' => '2026-12-01']);
$check($s === 201 && $b['data']['id'] === 'EMP-000005' && $count("SELECT COUNT(*) FROM employees WHERE email='new.hire@example.com' AND status='active'") === 1, 'create employee -> EMP-000005, e-mail lower-cased, status active');
[$s, $b] = $call('POST', '/api/employees', ['name' => 'Dup', 'email' => 'ADRIAN@example.com', 'departmentId' => 'DEP-01', 'position' => 'X', 'hireDate' => '2026-01-01']);
$check($s === 422 && isset($b['fields']['email']), 'duplicate e-mail -> 422');
[$s, $b] = $call('POST', '/api/employees', ['name' => 'Future', 'email' => 'f@example.com', 'departmentId' => 'DEP-03', 'position' => 'X', 'hireDate' => '2027-01-01']);
$check($s === 422 && isset($b['fields']['hireDate']) && isset($b['fields']['departmentId']), 'future hire date and inactive department are both reported at once -> 422');
$check($call('POST', '/api/employees', ['name' => 'Bad Date', 'email' => 'b@example.com', 'departmentId' => 'DEP-01', 'position' => 'X', 'hireDate' => '2026-02-31'])[1]['fields']['hireDate'] !== null, 'impossible calendar date -> 422');
$check($call('PUT', '/api/employees/EMP-000005', ['name' => 'New Hire', 'email' => 'new.hire@example.com', 'departmentId' => 'DEP-02', 'position' => 'Senior Analyst', 'hireDate' => '2026-12-01'])[0] === 200 && $count("SELECT COUNT(*) FROM employees WHERE id='EMP-000005' AND department_id='DEP-02' AND position='Senior Analyst'") === 1, 'update employee');
[$s, $b] = $call('PATCH', '/api/employees/EMP-000002/active', ['active' => false]);
$check($s === 409 && str_contains($b['error'], 'still holds 1 item'), 'cannot deactivate an employee who holds equipment -> 409');
$auth->id = 'EMP-000005';
$check($call('PATCH', '/api/employees/EMP-000005/active', ['active' => false])[0] === 409, 'cannot deactivate your own account -> 409');
$auth->id = 'EMP-000001';
$check($call('PATCH', '/api/employees/EMP-000005/active', ['active' => false])[0] === 200 && $count("SELECT COUNT(*) FROM employees WHERE id='EMP-000005' AND status='inactive'") === 1, 'employee without equipment can be deactivated');
$check($call('PATCH', '/api/employees/EMP-000005/active', ['active' => true])[0] === 200, 'and reactivated');
$check($call('PATCH', '/api/employees/EMP-000005/active', ['active' => true])[0] === 409, 'reactivating an active employee -> 409');

// ---------- system accounts (Users) ----------
[$s, $b] = $call('GET', '/api/users');
$byId = array_column($b['data'], null, 'id');
$check($s === 200 && count($b['data']) === 3 && $byId['USR-1']['self'] === true && $byId['USR-2']['self'] === false && $byId['USR-1']['roleLabel'] === 'Administrator' && $byId['USR-2']['roleLabel'] === 'IT Staff' && $byId['USR-1']['department'] === 'Information Technology' && $byId['USR-3']['status'] === 'Active', 'user list joins employee, department and role labels');
$check($call('GET', '/api/users/summary')[1]['data'] === ['total' => 3, 'active' => 3, 'admins' => 1, 'staff' => 1, 'employees' => 1, 'inactive' => 0], 'user summary counts');
[$s, $b] = $call('GET', '/api/users/form');
$empIds = array_column($b['data']['employees'], 'id');
$check($s === 200 && $empIds === ['EMP-000003', 'EMP-000005'] && count($b['data']['roles']) === 3 && $b['data']['employees'][0]['name'] === 'Camille Reyes · camille@example.com', 'user form lists only active employees without an account plus roles');
[$s, $b] = $call('POST', '/api/users', ['employeeId' => 'EMP-000003', 'role' => 'employee']);
$check($s === 201 && $b['data']['id'] === 'USR-004' && $count("SELECT COUNT(*) FROM users WHERE id='USR-004' AND employee_id='EMP-000003' AND email='camille@example.com' AND role_id='employee' AND status='Active' AND created_at='2026-12-20'") === 1, 'create account -> USR-004 linked to employee with employee e-mail');
$check($count("SELECT COUNT(*) FROM audit_logs WHERE action='User account created' AND module='Users' AND record LIKE 'USR-004%'") === 1, 'creating an account writes an audit entry');
[$s, $b] = $call('POST', '/api/users', ['employeeId' => 'EMP-000003', 'role' => 'employee']);
$check($s === 422 && str_contains($b['fields']['employeeId'], 'already has an account'), 'duplicate account for the same employee -> 422');
[$s, $b] = $call('POST', '/api/users', ['employeeId' => 'EMP-000001', 'role' => 'wizard']);
$check($s === 422 && isset($b['fields']['employeeId']) && isset($b['fields']['role']), 'already linked employee and unknown role reported together');
[$s, $b] = $call('POST', '/api/employees', ['name' => 'Temp Leaver', 'email' => 'temp.leaver@example.com', 'departmentId' => 'DEP-01', 'position' => 'Clerk', 'hireDate' => '2026-11-01']);
$check($s === 201 && $b['data']['id'] === 'EMP-000006' && $call('PATCH', '/api/employees/EMP-000006/active', ['active' => false])[0] === 200, 'temp employee created and deactivated for account checks');
[$s, $b] = $call('POST', '/api/users', ['employeeId' => 'EMP-000006', 'role' => 'employee']);
$check($s === 422 && str_contains($b['fields']['employeeId'], 'inactive'), 'cannot create an account for an inactive employee -> 422');
[$s, $b] = $call('PUT', '/api/users/USR-004', ['email' => 'Camille.Reyes@Example.com', 'role' => 'it_staff']);
$check($s === 200 && $count("SELECT COUNT(*) FROM users WHERE id='USR-004' AND email='camille.reyes@example.com' AND role_id='it_staff'") === 1, 'update account e-mail (lower-cased) and role');
[$s, $b] = $call('PUT', '/api/users/USR-004', ['email' => 'joshua@example.com', 'role' => 'it_staff']);
$check($s === 422 && isset($b['fields']['email']), 'duplicate account e-mail -> 422');
$check($call('PUT', '/api/users/USR-1', ['email' => 'adrian@example.com', 'role' => 'employee'])[0] === 200 && $count("SELECT COUNT(*) FROM users WHERE id='USR-1' AND role_id='admin'") === 1, 'editing your own account cannot change your role');
$auth->id = 'EMP-000002';
[$s, $b] = $call('PUT', '/api/users/USR-1', ['email' => 'adrian@example.com', 'role' => 'employee']);
$check($s === 422 && str_contains($b['fields']['role'], 'last active administrator'), 'cannot demote the last active administrator through edit -> 422');
$check($call('PUT', '/api/users/USR-999', ['email' => 'x@example.com', 'role' => 'employee'])[0] === 404, 'update unknown account -> 404');
$auth->id = 'EMP-000001';
[$s, $b] = $call('PATCH', '/api/users/USR-004/role', ['role' => 'employee']);
$check($s === 200 && $count("SELECT COUNT(*) FROM users WHERE id='USR-004' AND role_id='employee'") === 1 && $count("SELECT COUNT(*) FROM audit_logs WHERE action='User role changed' AND record LIKE 'USR-004%'") === 1, 'change role and write audit entry');
[$s, $b] = $call('PATCH', '/api/users/USR-004/role', ['role' => 'owner']);
$check($s === 422 && isset($b['fields']['role']), 'unknown role -> 422');
$check($call('PATCH', '/api/users/USR-1/role', ['role' => 'employee'])[0] === 409, 'cannot change your own role -> 409');
$auth->id = 'EMP-000002';
[$s, $b] = $call('PATCH', '/api/users/USR-1/role', ['role' => 'employee']);
$check($s === 409 && str_contains($b['error'], 'last active administrator'), 'cannot demote the last active administrator -> 409');
$auth->id = 'EMP-000001';
[$s, $b] = $call('PATCH', '/api/users/USR-1/active', ['active' => false]);
$check($s === 409 && str_contains($b['error'], 'own account'), 'cannot deactivate your own account -> 409');
$auth->id = 'EMP-000002';
[$s, $b] = $call('PATCH', '/api/users/USR-1/active', ['active' => false]);
$check($s === 409 && str_contains($b['error'], 'last active administrator'), 'cannot deactivate the last active administrator -> 409');
$auth->id = 'EMP-000001';
$check($call('PATCH', '/api/users/USR-2/active', ['active' => false])[0] === 200 && $count("SELECT COUNT(*) FROM users WHERE id='USR-2' AND status='Inactive'") === 1, 'deactivate another account');
[$s, $b] = $call('PATCH', '/api/users/USR-2/active', ['active' => false]);
$check($s === 409 && str_contains($b['error'], 'already inactive'), 'deactivating an inactive account -> 409');
$check($call('PATCH', '/api/users/USR-2/active', ['active' => true])[0] === 200 && $count("SELECT COUNT(*) FROM users WHERE id='USR-2' AND status='Active'") === 1, 'reactivate an account');
[$s, $b] = $call('PATCH', '/api/users/USR-2/active', ['active' => true]);
$check($s === 409 && str_contains($b['error'], 'already active'), 'activating an active account -> 409');
$check($call('PATCH', '/api/users/USR-3/active', ['active' => false])[0] === 200, 'deactivate account linked to an inactive employee');
[$s, $b] = $call('PATCH', '/api/users/USR-3/active', ['active' => true]);
$check($s === 409 && str_contains($b['error'], 'inactive employee'), 'cannot reactivate an account while its employee is inactive -> 409');
$check($call('PATCH', '/api/users/USR-999/active', ['active' => false])[0] === 404, 'unknown account -> 404');

// ---------- authorization ----------
$auth->caps = ['employees.directory.view'];
$check($call('POST', '/api/departments', ['name' => 'Nope'])[0] === 403 && $call('POST', '/api/employees', ['name' => 'N'])[0] === 403 && $call('PATCH', '/api/products/PRD-001/active', ['active' => false])[0] === 403 && $call('DELETE', '/api/locations/LOC-05')[0] === 403 && $call('GET', '/api/users')[0] === 403 && $call('POST', '/api/users', ['employeeId' => 'EMP-000005', 'role' => 'employee'])[0] === 403, 'read-only role cannot write anything or read system accounts -> 403');
$check($call('GET', '/api/employees')[0] === 200 && $call('GET', '/api/departments')[0] === 200, 'read-only role can still read');
$auth->caps = [];
$check($call('GET', '/api/employees')[0] === 403 && $call('GET', '/api/employees/EMP-000001')[0] === 403, 'role without directory access cannot read employees -> 403');
$check($count("SELECT COUNT(*) FROM departments WHERE name='Nope'") === 0, 'denied calls changed nothing');
$auth->id = 'EMP-000003';
$ref = $call('GET', '/api/reference')[1]['data'];
$emails = array_column($ref['employees'], 'email');
$check(count($ref['employees']) === 6 && count(array_filter($emails)) === 1 && $ref['employees'][2]['email'] === 'camille@example.com', 'reference snapshot hides other people\'s e-mail from roles without directory access');
$auth->caps = ['employees.directory.view'];
$check(count(array_filter(array_column($call('GET', '/api/reference')[1]['data']['employees'], 'email'))) === 6, 'reference snapshot includes e-mail for directory roles');
$check(array_keys($call('GET', '/api/reference')[1]['data']) === ['departments', 'locations', 'employees', 'categories', 'suppliers', 'products'], 'reference snapshot has every collection');
$auth->id = 'EMP-000001';
$auth->caps = ['departments.manage', 'locations.manage', 'products.manage', 'suppliers.manage', 'employees.manage', 'employees.directory.view', 'users.manage'];

// ---------- all-or-nothing writes ----------
$pdo->exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs WHEN NEW.action = 'Department added' BEGIN SELECT RAISE(ABORT, 'audit down'); END");
$before = $count('SELECT COUNT(*) FROM departments');
$s = $call('POST', '/api/departments', ['name' => 'Rollback Dept'])[0];
$check($s === 500 && $count('SELECT COUNT(*) FROM departments') === $before, 'if the audit entry cannot be written, the change is rolled back (500, no partial row)');
$pdo->exec('DROP TRIGGER fail_audit');
$check($call('POST', '/api/departments', ['name' => 'Rollback Dept'])[0] === 201, 'and works again afterwards');
$ids = $pdo->query("SELECT id FROM departments WHERE name IN ('Legal','Rollback Dept') ORDER BY id")->fetchAll(PDO::FETCH_COLUMN);
$check(count($ids) === 2 && $ids[0] !== $ids[1], 'ids stay unique');

// ---------- sign-in ----------
$svc = $container->get(AuthService::class);
$u = $svc->login('ADRIAN@example.com', 'correct horse', '127.0.0.1');
$check($u['id'] === 'EMP-000001' && $u['role'] === 'admin' && $u['initials'] === 'AM' && $session->user === $u, 'valid sign-in stores the identity (employee id, role, initials)');
$check($count("SELECT COUNT(*) FROM users WHERE id='USR-1' AND last_login_at='2026-12-20'") === 1, 'sign-in records the last-login date');
$svc->logout();
$check($session->user === null, 'sign-out clears the session');
$rejects = static function (string $email, string $pw, string $class) use ($svc): bool {
    try { $svc->login($email, $pw, 'c'); } catch (Throwable $e) { return $e instanceof $class && ($class !== AuthenticationException::class || $e->getMessage() === 'Incorrect email or password.'); }
    return false;
};
$check($rejects('adrian@example.com', 'wrong', AuthenticationException::class), 'wrong password -> generic failure');
$check($rejects('nobody@example.com', 'x', AuthenticationException::class), 'unknown e-mail -> the same generic failure');
$check($rejects('joshua@example.com', 'anything', AuthenticationException::class), 'account without a password cannot sign in');
$check($rejects('leaver@example.com', 'correct horse', AuthenticationException::class), 'inactive employee cannot sign in even with the right password');
$check($rejects('adrian@example.com', '', AuthenticationException::class), 'empty password refused');
for ($i = 0; $i < 4; $i++) { $rejects('adrian@example.com', 'bad' . $i, AuthenticationException::class); }
$check($rejects('adrian@example.com', 'correct horse', ThrottledException::class) && $session->user === null, 'after repeated failures the account is throttled even for the right password');

// ---------- account: theme preference ----------
$auth->id = 'EMP-000001';
[$s, $b] = $call('GET', '/api/account/preferences');
$check($s === 200 && $b['data']['theme'] === 'light', 'theme defaults to light for someone who never chose');
$check($call('PUT', '/api/account/preferences', ['theme' => 'dark'], false)[0] === 419, 'saving the theme without a CSRF token -> 419');
[$s, $b] = $call('PUT', '/api/account/preferences', ['theme' => 'dark', 'employeeId' => 'EMP-000003']);
$check($s === 200 && $b['data']['theme'] === 'dark' && $count("SELECT COUNT(*) FROM user_preferences WHERE employee_id='EMP-000001' AND theme='dark'") === 1 && $count("SELECT COUNT(*) FROM user_preferences WHERE employee_id='EMP-000003'") === 0, 'saving the theme stores it for the signed-in person only (an id in the body is ignored)');
$check($call('PUT', '/api/account/preferences', ['theme' => 'system'])[0] === 200 && $count('SELECT COUNT(*) FROM user_preferences') === 1 && $call('GET', '/api/account/preferences')[1]['data']['theme'] === 'system', 'changing the theme updates the same row');
foreach ([['theme' => 'blue'], ['theme' => 5], []] as $bad) {
    [$s, $b] = $call('PUT', '/api/account/preferences', $bad);
    $check($s === 422 && isset($b['fields']['theme']), 'an unknown theme value is refused with a field message: ' . json_encode($bad));
}
$auth->id = 'EMP-000002';
$check($call('GET', '/api/account/preferences')[1]['data']['theme'] === 'light', "one person's theme is never shown to another person");
$auth->id = 'EMP-000001';

// ---------- account: change password ----------
$check($call('GET', '/api/account/security')[1]['data']['canChangePassword'] === true, 'an account with a password can change it');
$auth->id = 'EMP-000002';
[$s, $b] = $call('GET', '/api/account/security');
$check($b['data']['canChangePassword'] === false, 'an account without a password is told there is nothing to change');
$check($call('PUT', '/api/account/password', ['current' => 'x', 'new' => 'longenough1', 'confirm' => 'longenough1'])[0] === 422, 'a passwordless account cannot set one through the change form -> 422');
$auth->id = 'EMP-000001';
$pw = static fn (string $c, string $n, string $f): array => $call('PUT', '/api/account/password', ['current' => $c, 'new' => $n, 'confirm' => $f]);
[$s, $b] = $pw('wrong', 'new password 1', 'new password 1');
$check($s === 422 && isset($b['fields']['current']), 'wrong current password -> field error on current');
[$s, $b] = $pw('correct horse', 'short', 'short');
$check($s === 422 && isset($b['fields']['new']), 'new password shorter than 8 -> field error on new');
[$s, $b] = $pw('correct horse', 'new password 1', 'different');
$check($s === 422 && isset($b['fields']['confirm']), 'confirmation that does not match -> field error on confirm');
[$s, $b] = $pw('correct horse', 'correct horse', 'correct horse');
$check($s === 422 && isset($b['fields']['new']), 'reusing the current password -> field error on new');
$check($hasher->verify('correct horse', (string) $pdo->query("SELECT password_hash FROM users WHERE id='USR-1'")->fetchColumn()), 'rejected attempts leave the password unchanged');
[$s, $b] = $pw('correct horse', 'new password 1', 'new password 1');
$h = (string) $pdo->query("SELECT password_hash FROM users WHERE id='USR-1'")->fetchColumn();
$check($s === 200 && $hasher->verify('new password 1', $h) && !$hasher->verify('correct horse', $h) && $h !== 'new password 1', 'a valid change stores a new hash (never the plain text) and the old password stops working');

echo PHP_EOL . ($fail === 0 ? 'ALL BACKEND CHECKS PASSED' : "$fail CHECK(S) FAILED") . PHP_EOL;
exit($fail === 0 ? 0 : 1);
