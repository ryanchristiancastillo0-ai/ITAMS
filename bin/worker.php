<?php
declare(strict_types=1);

/**
 * Database queue worker (CLI only).
 *
 *   php bin/worker.php                          process emails and Web Push jobs until max jobs/runtime
 *   php bin/worker.php --once                   process at most one job, then exit
 *   php bin/worker.php --queue=notifications    choose the queue (default from QUEUE_NAME)
 *   php bin/worker.php --max-jobs=20            stop after 20 claimed jobs
 *   php bin/worker.php --max-runtime=3600       stop after this many seconds
 *   php bin/worker.php --stop-when-empty        drain the queue once and exit (batch / Task Scheduler)
 *   php bin/worker.php --prune-logs             delete old finished logs/deliveries (MAIL_LOG_RETENTION_DAYS) and exit
 */
require dirname(__DIR__) . '/database/bootstrap.php';

use Itams\Contracts\ClockInterface;
use Itams\Exceptions\Queue\QueueConfigurationException;
use Itams\Jobs\SendEmailJob;
use Itams\Jobs\SendPushNotificationJob;
use Itams\Mail\MailSettings;
use Itams\Queue\DatabaseQueue;
use Itams\Queue\QueueSettings;
use Itams\Queue\Worker;
use Itams\Repositories\EmailLogRepository;
use Itams\Repositories\PushDeliveryRepository;
use Itams\Repositories\PushSubscriptionRepository;

/** @var \Itams\Core\Container $container */
$container = require BASE_PATH . '/app/bootstrap.php';

$options = [
    'once' => false, 'stop_when_empty' => false, 'prune' => false, 'help' => false,
    'queue' => null, 'max_jobs' => null, 'max_runtime' => null,
];

foreach (array_slice($argv, 1) as $arg) {
    if ($arg === '--help' || $arg === '-h') {
        $options['help'] = true;
    } elseif ($arg === '--once') {
        $options['once'] = true;
    } elseif ($arg === '--stop-when-empty') {
        $options['stop_when_empty'] = true;
    } elseif ($arg === '--prune-logs') {
        $options['prune'] = true;
    } elseif (preg_match('/^--queue=(.+)$/', $arg, $m) === 1) {
        $options['queue'] = trim($m[1]);
    } elseif (preg_match('/^--max-jobs=(\d+)$/', $arg, $m) === 1 && (int) $m[1] > 0) {
        $options['max_jobs'] = (int) $m[1];
    } elseif (preg_match('/^--max-runtime=(\d+)$/', $arg, $m) === 1 && (int) $m[1] > 0) {
        $options['max_runtime'] = (int) $m[1];
    } else {
        fwrite(STDERR, "Unknown or invalid option: $arg\nRun php bin/worker.php --help for usage.\n");
        exit(2);
    }
}

if ($options['help']) {
    fwrite(STDOUT, <<<TXT
Usage: php bin/worker.php [options]

  --once                 Process at most one job, then exit.
  --queue=NAME           Queue to work on (default: QUEUE_NAME, usually "emails").
  --max-jobs=N           Stop after claiming N jobs (default: WORKER_MAX_JOBS).
  --max-runtime=SECONDS  Stop after this many seconds (default: WORKER_MAX_RUNTIME).
  --stop-when-empty      Exit when no job is currently available (batch mode for Task Scheduler/cron).
  --prune-logs           Delete old finished email_logs older than MAIL_LOG_RETENTION_DAYS and exit.
  --help                 Show this help.

TXT);
    exit(0);
}

$clock = $container->get(ClockInterface::class);

try {
    $settings = $container->get(QueueSettings::class);
    if (is_string($options['queue']) && $options['queue'] !== '') {
        $settings = $settings->withQueue($options['queue']);
    }
    $settings->assertValid();
} catch (QueueConfigurationException | RuntimeException $e) {
    fwrite(STDERR, 'Queue configuration error: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}

/** @var Iterable<EmailLogRepository>|EmailLogRepository $logs */
$logs = $container->get(EmailLogRepository::class);

if ($options['prune']) {
    try {
        $mailSettings = $container->get(MailSettings::class);
        $cutoff = $clock->now()
            ->setTimezone(new DateTimeZone('UTC'))
            ->modify('-' . $mailSettings->logRetentionDays . ' days')
            ->format('Y-m-d H:i:s');
        $deleted = $logs->pruneTerminalBefore($cutoff);
        $pushDeleted = $container->get(PushDeliveryRepository::class)->pruneTerminalBefore($cutoff);
        $subsDeleted = $container->get(PushSubscriptionRepository::class)->pruneRevokedBefore($cutoff);
        fwrite(STDOUT, "Pruned $deleted email log(s), $pushDeleted push deliver(y|ies) and $subsDeleted revoked subscription(s) older than {$mailSettings->logRetentionDays} days." . PHP_EOL);
        exit(0);
    } catch (Throwable $e) {
        fwrite(STDERR, 'Prune failed: ' . get_class($e) . ': ' . $e->getMessage() . PHP_EOL);
        exit(1);
    }
}

try {
    $mailSettings = $container->get(MailSettings::class);
} catch (Throwable $e) {
    fwrite(STDERR, 'Configuration error: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}

if ($settings->isSync()) {
    fwrite(STDOUT, "QUEUE_CONNECTION=sync: jobs are processed during web requests after commit. The background worker is not used and no queued jobs were claimed." . PHP_EOL);
    exit(0);
}

if (!$mailSettings->enabled && !$container->get(\Itams\Push\PushSettings::class)->isEnabled()) {
    fwrite(STDOUT, 'Both email (MAIL_ENABLED=false) and Web Push (WEB_PUSH_ENABLED=false) are disabled. Jobs remain queued; no jobs were claimed.' . PHP_EOL);
    exit(0);
}

$logFile = BASE_PATH . '/storage/logs/worker.log';
$logger = static function (string $line) use ($logFile): void {
    $stamped = '[' . gmdate('Y-m-d H:i:s') . ' UTC] ' . $line;
    fwrite(STDERR, $stamped . PHP_EOL);
    $dir = dirname($logFile);
    if (is_dir($dir) && is_writable($dir)) {
        @file_put_contents($logFile, $stamped . PHP_EOL, FILE_APPEND | LOCK_EX);
    }
};

try {
    $queue = new DatabaseQueue($container->get(PDO::class), $settings);
    $handlers = [
        SendEmailJob::TYPE => $container->get(SendEmailJob::class),
        SendPushNotificationJob::TYPE => $container->get(SendPushNotificationJob::class),
    ];
    $worker = new Worker($queue, $settings, $handlers, $clock, $logger);
    $stats = $worker->run(array_filter([
        'queue' => $settings->queue,
        'once' => $options['once'],
        'stop_when_empty' => $options['stop_when_empty'],
        'max_jobs' => $options['max_jobs'],
        'max_runtime' => $options['max_runtime'],
    ], static fn (mixed $v): bool => $v !== null));
    fwrite(STDOUT, sprintf(
        "Worker finished: processed=%d succeeded=%d retried=%d failed=%d uncertain=%d recovered=%d paused=%d\n",
        $stats['processed'], $stats['succeeded'], $stats['retried'], $stats['failed'], $stats['uncertain'], $stats['recovered'], $stats['paused']
    ));
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, 'Worker error: ' . get_class($e) . ': ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
