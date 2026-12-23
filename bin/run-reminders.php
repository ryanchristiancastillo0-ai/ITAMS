<?php
declare(strict_types=1);

/**
 * Runs reminder/condition notifications (low stock, loan reminders, pending acknowledgements, overdue repairs, warranty expiring).
 * Safe to run repeatedly: each event key is deduped per recipient.
 *
 *   php bin/run-reminders.php
 */
require dirname(__DIR__) . '/database/bootstrap.php';

/** @var \Itams\Core\Container $container */
$container = require BASE_PATH . '/app/bootstrap.php';

try {
    $runner = $container->get(\Itams\Notifications\ReminderRunner::class);
    $result = $runner->run();
    foreach ($result as $rule => $count) {
        echo $rule . ': ' . $count . PHP_EOL;
    }
    echo 'ok' . PHP_EOL;
} catch (Throwable $e) {
    fwrite(STDERR, $e->getMessage() . PHP_EOL);
    exit(1);
}
