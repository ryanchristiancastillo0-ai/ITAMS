<?php
declare(strict_types=1);

/**
 * php bin/seed.php                         seed everything with the demo data
 * php bin/seed.php --only=ProductSeeder    run chosen seeders only (comma separated)
 * Seeding REPLACES the rows of the tables it covers. It refuses to run when APP_ENV=production.
 */
require dirname(__DIR__) . '/database/bootstrap.php';

use Itams\Database\JsonRowSource;
use Itams\Database\PasswordFillingRowSource;
use Itams\Database\Seeders\SequenceSeeder;
use Itams\Infrastructure\NativePasswordHasher;
use Itams\Database\PdoTableWriter;
use Itams\Database\Seeders\AuditSeeder;
use Itams\Database\Seeders\DatabaseSeeder;
use Itams\Database\Seeders\DepartmentSeeder;
use Itams\Database\Seeders\EmployeeAvatarSeeder;
use Itams\Database\Seeders\EmployeeSeeder;
use Itams\Database\Seeders\InventorySeeder;
use Itams\Database\Seeders\LocationSeeder;
use Itams\Database\Seeders\MaintenanceSeeder;
use Itams\Database\Seeders\NotificationSeeder;
use Itams\Database\Seeders\ProductImageSeeder;
use Itams\Database\Seeders\ProductSeeder;
use Itams\Database\Seeders\RequestSeeder;
use Itams\Database\Seeders\RoleSeeder;
use Itams\Database\Seeders\TransactionSeeder;
use Itams\Database\Seeders\UserSeeder;

$only = [];
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--only=')) {
        $only = array_values(array_filter(explode(',', substr($arg, 7))));
    }
}

try {
    $env = itams_env();
    if ($env->get('APP_ENV', 'production') === 'production') {
        throw new RuntimeException('Refusing to seed demo data while APP_ENV=production.');
    }
    $pdo = itams_pdo($env);
    $writer = new PdoTableWriter($pdo);
    $rows = new JsonRowSource(BASE_PATH . '/database/seeders/data');

    // Every demo account gets the same password: SEED_PASSWORD from .env, or 12345678 when it is empty.
    $password = (string) $env->get('SEED_PASSWORD', '');
    $generated = false;
    if ($password === '') {
        $password = '12345678'; // local demo default (this command refuses to run when APP_ENV=production)
    }
    if (strlen($password) < 8) {
        throw new RuntimeException('SEED_PASSWORD must be at least 8 characters.');
    }
    $userRows = new PasswordFillingRowSource($rows, new NativePasswordHasher(), $password);

    // Dependency order: parents before children. To add a seeder, add one line.
    $seeders = [
        new RoleSeeder(require BASE_PATH . '/config/roles.php', require BASE_PATH . '/config/permissions.php', $writer),
        new LocationSeeder($rows, $writer),
        new DepartmentSeeder($rows, $writer),
        new EmployeeSeeder($rows, $writer),
        new UserSeeder($userRows, $writer),
        new EmployeeAvatarSeeder($pdo, $env),
        new ProductSeeder($rows, $writer),
        new ProductImageSeeder($pdo, $env),
        new InventorySeeder($rows, $writer),
        new TransactionSeeder($rows, $writer),
        new MaintenanceSeeder($rows, $writer),
        new RequestSeeder($rows, $writer),
        new NotificationSeeder($rows, $writer),
        new AuditSeeder($rows, $writer),
        new SequenceSeeder($rows, $writer),
    ];

    $totals = (new DatabaseSeeder($seeders, $writer, 'itams_say'))->run($only);
    itams_say('Seeded ' . count($totals) . ' tables, ' . array_sum($totals) . ' rows.');
    if ($only === [] || in_array('UserSeeder', $only, true)) {
        itams_say('Demo accounts sign in with their e-mail (see database/seeders/data/users.json) and the password: ' . $password);
    }
} catch (Throwable $e) {
    fwrite(STDERR, 'Error: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
