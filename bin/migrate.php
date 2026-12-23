<?php
declare(strict_types=1);

/**
 * php bin/migrate.php            run pending migrations
 * php bin/migrate.php status     list migrations and their batch
 * php bin/migrate.php rollback   undo the last batch
 * php bin/migrate.php fresh --force   drop every table, then migrate (never in production)
 * php bin/migrate.php fresh --force --admin-only   drop every table, migrate, then seed only the admin account
 */
require dirname(__DIR__) . '/database/bootstrap.php';

use Itams\Database\FileMigrationSource;
use Itams\Database\JsonRowSource;
use Itams\Database\Migrator;
use Itams\Database\PasswordFillingRowSource;
use Itams\Database\PdoMigrationLog;
use Itams\Database\PdoSchemaManager;
use Itams\Database\PdoTableWriter;
use Itams\Database\Seeders\AdminOnlySeeder;
use Itams\Database\Seeders\DatabaseSeeder;
use Itams\Database\Seeders\RoleSeeder;
use Itams\Database\SqlMigrationParser;
use Itams\Infrastructure\NativePasswordHasher;

$command = $argv[1] ?? 'migrate';
$force = in_array('--force', $argv, true);
$adminOnly = in_array('--admin-only', $argv, true);

try {
    $env = itams_env();
    $pdo = itams_pdo($env);
    $schema = new PdoSchemaManager($pdo);
    $migrator = new Migrator(
        new FileMigrationSource(BASE_PATH . '/database/migrations', new SqlMigrationParser()),
        new PdoMigrationLog($pdo),
        $schema,
        $schema,
        'itams_say',
    );

    if ($adminOnly && $command !== 'fresh') {
        throw new InvalidArgumentException('--admin-only can only be used with fresh.');
    }

    switch ($command) {
        case 'migrate':
            $ran = $migrator->migrate();
            itams_say($ran ? count($ran) . ' migration(s) applied.' : 'Database is up to date.');
            break;
        case 'status':
            foreach ($migrator->status() as $row) {
                itams_say(sprintf('  %-45s %s', $row['name'], $row['batch'] === null ? 'pending' : 'batch ' . $row['batch']));
            }
            break;
        case 'rollback':
            $migrator->rollback();
            break;
        case 'fresh':
            if ($env->get('APP_ENV', 'production') === 'production') {
                throw new RuntimeException('Refusing to run "fresh" while APP_ENV=production.');
            }
            if (!$force) {
                throw new RuntimeException('"fresh" deletes every table. Re-run with --force to confirm.');
            }
            $migrator->fresh();
            if ($adminOnly) {
                $writer = new PdoTableWriter($pdo);
                $rows = new JsonRowSource(BASE_PATH . '/database/seeders/data');
                $password = (string) $env->get('SEED_PASSWORD', '');
                if ($password === '') {
                    $password = '12345678'; // local demo default (fresh refuses to run when APP_ENV=production)
                }
                if (strlen($password) < 8) {
                    throw new RuntimeException('SEED_PASSWORD must be at least 8 characters.');
                }
                $seeders = [
                    new RoleSeeder(require BASE_PATH . '/config/roles.php', require BASE_PATH . '/config/permissions.php', $writer),
                    new AdminOnlySeeder(new PasswordFillingRowSource($rows, new NativePasswordHasher(), $password), $writer),
                ];
                (new DatabaseSeeder($seeders, $writer, 'itams_say'))->run();
                itams_say('Schema reset with the admin account only. Sign in with the seeded admin e-mail and password.');
            }
            break;
        default:
            throw new InvalidArgumentException("Unknown command '$command'. Use: migrate, status, rollback, fresh.");
    }
} catch (Throwable $e) {
    fwrite(STDERR, 'Error: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
