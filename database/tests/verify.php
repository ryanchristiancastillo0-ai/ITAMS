<?php
declare(strict_types=1);

/**
 * Offline checks (no database needed):  php database/tests/verify.php
 *  1. every migration parses and has Up and Down SQL
 *  2. migrations run in order through the real Migrator, against in-memory fakes of its interfaces
 *  3. rollback undoes the last batch in reverse order
 *  4. every seed row that points at another table points at a row that exists (foreign keys read FROM the migrations)
 *  5. every column in the seed files exists in its table definition, and every NOT NULL column without a default is filled
 *  6. seeders write every data file exactly once
 */
define('BASE_PATH', dirname(__DIR__, 2));
require BASE_PATH . '/app/autoload.php';

use Itams\Database\Contracts\MigrationLogInterface;
use Itams\Database\Contracts\SchemaResetInterface;
use Itams\Database\Contracts\SqlExecutorInterface;
use Itams\Database\Contracts\TableWriterInterface;
use Itams\Database\FileMigrationSource;
use Itams\Database\JsonRowSource;
use Itams\Database\Migrator;
use Itams\Database\Seeders\DatabaseSeeder;
use Itams\Database\Seeders\RoleSeeder;
use Itams\Database\SqlMigrationParser;

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) {
        $fail++;
    }
};

// ---------- fakes: proof that the Migrator only depends on interfaces ----------
final class FakeSql implements SqlExecutorInterface, SchemaResetInterface
{
    public array $ran = [];
    public function execute(string $sql): void { $this->ran[] = $sql; }
    public function dropAllTables(): void { $this->ran[] = 'DROP ALL'; }
}
final class FakeLog implements MigrationLogInterface
{
    public array $rows = [];
    public function prepare(): void {}
    public function applied(): array { return $this->rows; }
    public function nextBatch(): int { return ($this->rows ? max($this->rows) : 0) + 1; }
    public function record(string $name, int $batch): void { $this->rows[$name] = $batch; }
    public function forget(string $name): void { unset($this->rows[$name]); }
}
final class FakeWriter implements TableWriterInterface
{
    public array $inserted = [];
    public array $truncated = [];
    public function truncate(string $table): void { $this->truncated[] = $table; }
    public function insert(string $table, array $rows): int { $this->inserted[$table] = ($this->inserted[$table] ?? 0) + count($rows); return count($rows); }
    public function withoutForeignKeyChecks(callable $work): void { $work(); }
}

// ---------- 1. parse ----------
$source = new FileMigrationSource(BASE_PATH . '/database/migrations', new SqlMigrationParser());
$migrations = $source->all();
$check(count($migrations) >= 20, count($migrations) . ' migrations found');
$bad = array_filter($migrations, static fn ($m) => $m->up === [] || $m->down === []);
$check($bad === [], 'every migration has Up and Down statements');
$names = array_map(static fn ($m) => $m->name, $migrations);
$sorted = $names; sort($sorted, SORT_STRING);
$check($names === $sorted && count(array_unique(array_map(static fn ($n) => substr($n, 0, 3), $names))) === count($names), 'numbering is unique and ordered');

// ---------- 2 & 3. migrator against fakes ----------
$sql = new FakeSql(); $log = new FakeLog();
$m = new Migrator($source, $log, $sql, $sql);
$ran = $m->migrate();
$check(count($ran) === count($migrations) && count($log->rows) === count($migrations), 'migrate applied all, recorded all');
$check($m->migrate() === [], 'second migrate does nothing');
$check(count(array_filter($m->status(), static fn ($r) => $r['batch'] === null)) === 0, 'status shows no pending');
$before = count($sql->ran);
$rolled = $m->rollback();
$check($rolled === array_reverse($ran) && $log->rows === [], 'rollback undoes the whole batch, newest first');
$check(count($sql->ran) > $before, 'rollback executed Down statements');

// ---------- schema model parsed from the migrations (tables, columns, FKs) ----------
$tables = [];
foreach ($migrations as $mg) {
    foreach ($mg->up as $stmt) {
        if (preg_match('/^CREATE TABLE (\w+) \((.*)\)\s*ENGINE/s', $stmt, $t)) {
            $cols = []; $fks = [];
            foreach (preg_split('/,\s*\n/', $t[2]) as $line) {
                $line = trim($line);
                if (preg_match('/^CONSTRAINT \w+ FOREIGN KEY \((\w+)\) REFERENCES (\w+) \((\w+)\)/', $line, $f)) { $fks[] = [$f[1], $f[2], $f[3]]; continue; }
                if (preg_match('/^(PRIMARY KEY|UNIQUE KEY|KEY|CONSTRAINT)\b/', $line)) { continue; }
                if (preg_match('/^(\w+)\s+(.+)$/s', $line, $c)) {
                    $cols[$c[1]] = ['required' => stripos($c[2], 'NOT NULL') !== false && stripos($c[2], 'DEFAULT') === false && stripos($c[2], 'AUTO_INCREMENT') === false];
                }
            }
            $tables[$t[1]] = ['cols' => $cols, 'fks' => $fks];
        }
        if (preg_match('/^ALTER TABLE (\w+) ADD CONSTRAINT \w+ FOREIGN KEY \((\w+)\) REFERENCES (\w+) \((\w+)\)/', $stmt, $a)) {
            $tables[$a[1]]['fks'][] = [$a[2], $a[3], $a[4]];
        }
    }
}
$check(count($tables) >= 30, count($tables) . ' tables parsed from migrations');

// ---------- 4 & 5. data against schema ----------
$rowsSrc = new JsonRowSource(BASE_PATH . '/database/seeders/data');
$data = [];
foreach (glob(BASE_PATH . '/database/seeders/data/*.json') as $f) { $data[basename($f, '.json')] = $rowsSrc->rows(basename($f, '.json')); }
$roles = require BASE_PATH . '/config/roles.php'; $perms = require BASE_PATH . '/config/permissions.php';
$data['roles'] = array_map(static fn ($id) => ['id' => $id], array_keys($roles));
$missingTables = array_diff(array_keys($data), array_keys($tables));
$check($missingTables === [], 'every data file has a table' . ($missingTables ? ' (missing: ' . implode(',', $missingTables) . ')' : ''));

$colErrors = [];
foreach ($data as $table => $rows) {
    if (!isset($tables[$table]) || $rows === []) { continue; }
    foreach (array_keys($rows[0]) as $c) { if (!isset($tables[$table]['cols'][$c])) { $colErrors[] = "$table.$c unknown column"; } }
    foreach ($tables[$table]['cols'] as $c => $meta) {
        if (!$meta['required'] || $table === 'roles') { continue; }
        foreach ($rows as $i => $r) { if (!array_key_exists($c, $r) || $r[$c] === null) { $colErrors[] = "$table.$c is NULL in row $i"; break; } }
    }
}
$check($colErrors === [], 'seed columns match the tables, NOT NULL columns are filled' . ($colErrors ? ': ' . implode('; ', array_slice($colErrors, 0, 6)) : ''));

$fkErrors = []; $fkChecked = 0;
foreach ($tables as $table => $def) {
    foreach ($def['fks'] as [$col, $refTable, $refCol]) {
        $valid = array_flip(array_map(static fn ($r) => (string) $r[$refCol], $data[$refTable] ?? []));
        foreach ($data[$table] ?? [] as $r) {
            if (($r[$col] ?? null) === null) { continue; }
            $fkChecked++;
            if (!isset($valid[(string) $r[$col]])) { $fkErrors[$table . '.' . $col . ' -> ' . $refTable . ' = ' . $r[$col]] = true; }
        }
    }
}
$check($fkErrors === [], "$fkChecked foreign-key values resolve to existing rows" . ($fkErrors ? ': ' . implode('; ', array_slice(array_keys($fkErrors), 0, 8)) : ''));

// ---------- 6. seeders against a fake writer ----------
$w = new FakeWriter();
$seeders = [
    new RoleSeeder($roles, $perms, $w),
    new Itams\Database\Seeders\LocationSeeder($rowsSrc, $w), new Itams\Database\Seeders\DepartmentSeeder($rowsSrc, $w), new Itams\Database\Seeders\EmployeeSeeder($rowsSrc, $w),
    new Itams\Database\Seeders\UserSeeder($rowsSrc, $w), new Itams\Database\Seeders\ProductSeeder($rowsSrc, $w), new Itams\Database\Seeders\InventorySeeder($rowsSrc, $w),
    new Itams\Database\Seeders\TransactionSeeder($rowsSrc, $w), new Itams\Database\Seeders\MaintenanceSeeder($rowsSrc, $w), new Itams\Database\Seeders\RequestSeeder($rowsSrc, $w),
    new Itams\Database\Seeders\NotificationSeeder($rowsSrc, $w),
    new Itams\Database\Seeders\AuditSeeder($rowsSrc, $w), new Itams\Database\Seeders\SequenceSeeder($rowsSrc, $w),
];
$totals = (new DatabaseSeeder($seeders, $w))->run();
$uncovered = array_diff(array_keys($data), ['roles'], array_keys($totals));
$check($uncovered === [], 'every data file is written by a seeder' . ($uncovered ? ' (not covered: ' . implode(',', $uncovered) . ')' : ''));
$check(($totals['roles'] ?? 0) === 3 && ($totals['role_permissions'] ?? 0) > 40, 'roles and permissions seeded from config (' . ($totals['role_permissions'] ?? 0) . ' grants)');
$check(count($w->truncated) === count($totals), 'each table cleared once before insert');
try { (new DatabaseSeeder($seeders, $w))->run(['NoSuchSeeder']); $check(false, 'unknown seeder name is rejected'); } catch (InvalidArgumentException) { $check(true, 'unknown seeder name is rejected'); }
$w2 = new FakeWriter();
(new DatabaseSeeder([new Itams\Database\Seeders\DepartmentSeeder($rowsSrc, $w2)], $w2))->run(['DepartmentSeeder']);
$check(array_keys($w2->inserted) === ['departments'], '--only runs just the chosen seeder');

// ---------- 7. admin-only reset data ----------
$adminWriter = new FakeWriter();
$adminSeeders = [
    new RoleSeeder($roles, $perms, $adminWriter),
    new Itams\Database\Seeders\AdminOnlySeeder(
        new Itams\Database\PasswordFillingRowSource($rowsSrc, new Itams\Infrastructure\NativePasswordHasher(), '12345678'),
        $adminWriter,
    ),
];
$adminTotals = (new DatabaseSeeder($adminSeeders, $adminWriter))->run();
$check(array_keys($adminTotals) === ['roles', 'role_permissions', 'locations', 'departments', 'employees', 'users'], 'admin-only seed touches only roles/permissions and the admin chain');
$check(($adminTotals['locations'] ?? 0) === 2 && ($adminTotals['departments'] ?? 0) === 1 && ($adminTotals['employees'] ?? 0) === 1 && ($adminTotals['users'] ?? 0) === 1, 'admin-only seed writes one admin account with its required location/department/employee rows');

echo PHP_EOL . ($fail === 0 ? 'ALL DATABASE CHECKS PASSED' : "$fail CHECK(S) FAILED") . PHP_EOL;
exit($fail === 0 ? 0 : 1);
