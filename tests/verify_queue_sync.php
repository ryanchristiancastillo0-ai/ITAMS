<?php
declare(strict_types=1);

/**
 * php tests/verify_queue_sync.php
 * Offline checks for hybrid queue dispatch: QUEUE_CONNECTION=sync executes newly dispatched jobs
 * after the outermost transaction commits; database mode behavior remains unchanged.
 * Uses in-memory SQLite + fake transports: no network, no real email/push.
 */
define('BASE_PATH', dirname(__DIR__));
ini_set('error_log', sys_get_temp_dir() . '/itams-verify-queue-sync.log');
require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/autoload.php';

use Itams\Contracts\ClockInterface;
use Itams\Contracts\JobDispatcherInterface;
use Itams\Contracts\MailTransportInterface;
use Itams\Contracts\PushTransportInterface;
use Itams\Exceptions\Queue\QueueConfigurationException;
use Itams\Infrastructure\PdoTransactionManager;
use Itams\Jobs\SendEmailJob;
use Itams\Jobs\SendPushNotificationJob;
use Itams\Mail\DeliveryResult;
use Itams\Mail\EmailMessage;
use Itams\Mail\EmailTemplateService;
use Itams\Mail\MailSettings;
use Itams\Push\PushResult;
use Itams\Push\PushSettings;
use Itams\Queue\DatabaseQueue;
use Itams\Queue\QueueSettings;
use Itams\Queue\SyncJobDispatcher;
use Itams\Repositories\EmailLogRepository;
use Itams\Repositories\PdoNotificationRepository;
use Itams\Repositories\PushDeliveryRepository;
use Itams\Repositories\PushSubscriptionRepository;
use Itams\Services\Mail\EmailService;

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) {
        $fail++;
    }
};

final class TestClock implements ClockInterface
{
    public function __construct(public DateTimeImmutable $at) {}
    public function now(): DateTimeImmutable { return $this->at; }
    public function today(): string { return $this->at->format('Y-m-d'); }
    public function advance(int $seconds): void { $this->at = $this->at->modify('+' . $seconds . ' seconds'); }
}

final class FakeMailTransport implements MailTransportInterface
{
    /** @var list<array{message:EmailMessage,mode:string}> */
    public array $sent = [];
    /** @var list<DeliveryResult> */
    public array $results = [];
    public function send(EmailMessage $message, string $deliveryMode): DeliveryResult
    {
        $this->sent[] = ['message' => $message, 'mode' => $deliveryMode];
        return array_shift($this->results) ?? DeliveryResult::accepted('msg-1');
    }
}

final class FakePushTransport implements PushTransportInterface
{
    /** @var list<array<string,mixed>> */
    public array $sent = [];
    /** @var list<PushResult> */
    public array $results = [];
    public function send(array $subscription, array $payload, array $options = []): PushResult
    {
        $this->sent[] = ['subscription' => $subscription, 'payload' => $payload, 'options' => $options];
        return array_shift($this->results) ?? PushResult::accepted(201);
    }
}

function db(): PDO
{
    $pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $pdo->exec('CREATE TABLE jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, queue TEXT NOT NULL, job_type TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3, available_at TEXT NOT NULL, reserved_at TEXT NULL, reserved_by TEXT NULL, reservation_token TEXT NULL, dedupe_key TEXT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)');
    $pdo->exec('CREATE UNIQUE INDEX jobs_dedupe_key_uq ON jobs(dedupe_key) WHERE dedupe_key IS NOT NULL');
    $pdo->exec("CREATE TABLE failed_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, original_job_id INTEGER NULL, queue TEXT NOT NULL, job_type TEXT NOT NULL, payload TEXT NOT NULL, attempts INTEGER NOT NULL, error_code TEXT NULL, error_message TEXT NULL, failed_at TEXT NOT NULL, created_at TEXT NOT NULL)");
    $pdo->exec("CREATE TABLE email_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id TEXT NULL, recipient_email TEXT NOT NULL, recipient_name TEXT NULL, email_type TEXT NOT NULL, template TEXT NOT NULL, template_data TEXT NULL, subject TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'brevo', provider_message_id TEXT NULL, delivery_mode TEXT NOT NULL, status TEXT NOT NULL, idempotency_key TEXT NULL, attempts INTEGER NOT NULL DEFAULT 0, queued_at TEXT NULL, processing_at TEXT NULL, accepted_at TEXT NULL, failed_at TEXT NULL, error_code TEXT NULL, error_message TEXT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
    $pdo->exec('CREATE UNIQUE INDEX email_logs_idempotency_uq ON email_logs(idempotency_key) WHERE idempotency_key IS NOT NULL');
    $pdo->exec("CREATE TABLE push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id TEXT NOT NULL, endpoint TEXT NOT NULL, endpoint_hash TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, content_encoding TEXT NOT NULL DEFAULT 'aes128gcm', device_name TEXT NULL, browser_name TEXT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_used_at TEXT NULL, revoked_at TEXT NULL, expires_at TEXT NULL)");
    $pdo->exec('CREATE UNIQUE INDEX push_subscriptions_hash_uq ON push_subscriptions(endpoint_hash)');
    $pdo->exec("CREATE TABLE push_deliveries (id INTEGER PRIMARY KEY AUTOINCREMENT, notification_id TEXT NOT NULL, subscription_id INTEGER NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, provider_status INTEGER NULL, error_code TEXT NULL, error_message TEXT NULL, accepted_at TEXT NULL, failed_at TEXT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
    $pdo->exec('CREATE UNIQUE INDEX push_deliveries_unique_uq ON push_deliveries(notification_id, subscription_id)');
    $pdo->exec("CREATE TABLE notifications (id TEXT PRIMARY KEY, to_employee_id TEXT NOT NULL, actor_employee_id TEXT NULL, type TEXT NOT NULL, category TEXT NOT NULL, priority TEXT NOT NULL, title TEXT NOT NULL, message TEXT NULL, reference_type TEXT NULL, reference_id TEXT NULL, path TEXT NULL, employee_path TEXT NULL, is_read INTEGER NOT NULL DEFAULT 0, event_key TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT NULL)");
    $pdo->exec('CREATE UNIQUE INDEX notifications_event_key_uq ON notifications(to_employee_id, event_key)');
    $pdo->exec("CREATE TABLE notification_preferences (employee_id TEXT PRIMARY KEY, sound INTEGER NOT NULL DEFAULT 0, toast INTEGER NOT NULL DEFAULT 1, push_enabled INTEGER NOT NULL DEFAULT 1, muted_types TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL)");
    $pdo->exec("CREATE TABLE employees (id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'active')");
    $pdo->exec("CREATE TABLE users (id TEXT PRIMARY KEY, employee_id TEXT NOT NULL, email TEXT NOT NULL, role_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Active')");
    return $pdo;
}

$clock = new TestClock(new DateTimeImmutable('2026-01-01 00:00:00', new DateTimeZone('UTC')));
$now = '2026-01-01 00:00:00';

$mailSettings = new MailSettings('brevo', true, 'sandbox', 'k', 'sender@itams.test', 'ITAMS', 'dev@itams.test', 5, 10, 'https://example.test', 90);
$pushSettings = new PushSettings(true, 'mailto:test@example.com', str_repeat('A', 86), str_repeat('B', 43), 3600, 3, 15, '/assets/images/notification-icon.png');

$queueSettingsDb = new QueueSettings('database', 'notifications', 3, 1, 120, [30, 120], 100, 3600);
$queueSettingsSync = new QueueSettings('sync', 'notifications', 3, 1, 120, [30, 120], 100, 3600);

// A. QueueSettings validation
$check($queueSettingsDb->isDatabase() && !$queueSettingsDb->isSync(), 'QueueSettings database mode detected');
$check($queueSettingsSync->isSync() && !$queueSettingsSync->isDatabase(), 'QueueSettings sync mode detected');
$bad = false;
try { (new QueueSettings('redis', 'notifications'))->assertValid(); } catch (QueueConfigurationException $e) { $bad = $e->getMessage() === 'QUEUE_CONNECTION must be "database" or "sync".'; }
$check($bad, 'unknown QUEUE_CONNECTION is rejected clearly');

// B. PdoTransactionManager afterCommit
$pdoB = db();
$txB = new PdoTransactionManager($pdoB);
$ran = [];
$txB->afterCommit(static function () use (&$ran): void { $ran[] = 'immediate-no-tx'; });
$check($ran === ['immediate-no-tx'], 'afterCommit runs immediately when no transaction is active');

$ran = [];
$txB->run(function () use ($txB, &$ran): void {
    $txB->afterCommit(static function () use (&$ran): void { $ran[] = 'outer'; });
    $txB->run(function () use ($txB, &$ran): void {
        $txB->afterCommit(static function () use (&$ran): void { $ran[] = 'nested'; });
        $ran[] = 'nested-work';
    });
    $ran[] = 'outer-work';
});
$check($ran === ['nested-work', 'outer-work', 'outer', 'nested'], 'afterCommit callbacks run after outermost commit (nested tx defers)');

$ran = [];
try {
    $txB->run(function () use ($txB, &$ran): void {
        $txB->afterCommit(static function () use (&$ran): void { $ran[] = 'should-not-run'; });
        throw new RuntimeException('boom');
    });
} catch (RuntimeException $e) {
    $ran[] = 'rolled-back';
}
$check($ran === ['rolled-back'], 'afterCommit callbacks do not run on rollback');

// C. Sync email dispatch: executes after commit, no jobs row needed
$pdoC = db();
$txC = new PdoTransactionManager($pdoC);
$emailLogsC = new EmailLogRepository($pdoC);
$pushDeliveriesC = new PushDeliveryRepository($pdoC);
$pushSubsC = new PushSubscriptionRepository($pdoC);
$notifRepoC = new PdoNotificationRepository($pdoC);
$fakeMailC = new FakeMailTransport();
$emailJobC = new SendEmailJob($emailLogsC, $mailSettings, new EmailTemplateService(), $fakeMailC, $clock);
$fakePushC = new FakePushTransport();
$pushJobC = new SendPushNotificationJob($pushDeliveriesC, $pushSubsC, $notifRepoC, $pushSettings, $fakePushC, $clock);
$syncDispatcherC = new SyncJobDispatcher($txC, $clock, $queueSettingsSync, $emailJobC, $pushJobC, $emailLogsC, $pushDeliveriesC);
$emailServiceC = new EmailService($emailLogsC, $syncDispatcherC, $mailSettings, $queueSettingsSync, new EmailTemplateService(), $txC, $clock);
$resultC = $emailServiceC->queue([
    'email_type' => 'test',
    'template' => 'test',
    'recipient_email' => 'user@example.com',
    'recipient_name' => 'User',
    'subject' => 'Hello',
    'template_data' => ['headline' => 'Hi', 'message' => 'Body'],
    'idempotency_key' => 'sync-email-1',
]);
$check(count($fakeMailC->sent) === 1, 'sync mode sends email automatically (no worker)');
$jobsC = $pdoC->query('SELECT COUNT(*) FROM jobs')->fetchColumn();
$check((int) $jobsC === 0, 'sync mode does not create jobs table rows');
$logC = $emailLogsC->find($resultC['email_log_id']);
$check(is_array($logC) && $logC['status'] === 'sandbox', 'sync mode records actual email status (sandbox)');
$check($resultC['status'] === 'sandbox', 'EmailService returns actual status in sync mode');

// D. Rolled-back tx does not send
$pdoD = db();
$txD = new PdoTransactionManager($pdoD);
$emailLogsD = new EmailLogRepository($pdoD);
$pushDeliveriesD = new PushDeliveryRepository($pdoD);
$pushSubsD = new PushSubscriptionRepository($pdoD);
$notifRepoD = new PdoNotificationRepository($pdoD);
$fakeMailD = new FakeMailTransport();
$emailJobD = new SendEmailJob($emailLogsD, $mailSettings, new EmailTemplateService(), $fakeMailD, $clock);
$pushJobD = new SendPushNotificationJob($pushDeliveriesD, $pushSubsD, $notifRepoD, $pushSettings, new FakePushTransport(), $clock);
$syncDispatcherD = new SyncJobDispatcher($txD, $clock, $queueSettingsSync, $emailJobD, $pushJobD, $emailLogsD, $pushDeliveriesD);
$emailServiceD = new EmailService($emailLogsD, $syncDispatcherD, $mailSettings, $queueSettingsSync, new EmailTemplateService(), $txD, $clock);
try {
    $txD->run(function () use ($emailServiceD, $pdoD): void {
        $emailServiceD->queue([
            'email_type' => 'test',
            'template' => 'test',
            'recipient_email' => 'user@example.com',
            'subject' => 'Hello',
            'template_data' => ['headline' => 'Hi', 'message' => 'Body'],
            'idempotency_key' => 'rollback-email-1',
        ]);
        throw new RuntimeException('force rollback');
    });
} catch (RuntimeException $e) {
    // expected
}
$check(count($fakeMailD->sent) === 0, 'rolled-back transaction does not send sync email');
$logCountD = (int) $pdoD->query('SELECT COUNT(*) FROM email_logs')->fetchColumn();
$check($logCountD === 0, 'rolled-back transaction leaves no email log');

// E. Nested transaction defers send until outer commit
$pdoE = db();
$txE = new PdoTransactionManager($pdoE);
$emailLogsE = new EmailLogRepository($pdoE);
$pushDeliveriesE = new PushDeliveryRepository($pdoE);
$pushSubsE = new PushSubscriptionRepository($pdoE);
$notifRepoE = new PdoNotificationRepository($pdoE);
$fakeMailE = new FakeMailTransport();
$emailJobE = new SendEmailJob($emailLogsE, $mailSettings, new EmailTemplateService(), $fakeMailE, $clock);
$pushJobE = new SendPushNotificationJob($pushDeliveriesE, $pushSubsE, $notifRepoE, $pushSettings, new FakePushTransport(), $clock);
$syncDispatcherE = new SyncJobDispatcher($txE, $clock, $queueSettingsSync, $emailJobE, $pushJobE, $emailLogsE, $pushDeliveriesE);
$emailServiceE = new EmailService($emailLogsE, $syncDispatcherE, $mailSettings, $queueSettingsSync, new EmailTemplateService(), $txE, $clock);
$txE->run(function () use ($txE, $emailServiceE, $fakeMailE, &$check): void {
    $txE->run(function () use ($emailServiceE, $fakeMailE, &$check): void {
        $emailServiceE->queue([
            'email_type' => 'test',
            'template' => 'test',
            'recipient_email' => 'nested@example.com',
            'subject' => 'Nested',
            'template_data' => ['headline' => 'Hi', 'message' => 'Body'],
            'idempotency_key' => 'nested-email-1',
        ]);
        // inside nested tx, callback is deferred; but note EmailService itself uses tx->run (joins outer)
    });
    $check(count($fakeMailE->sent) === 0, 'nested transaction does not send before outer commit');
});
$check(count($fakeMailE->sent) === 1, 'email sends after outermost commit');

// F. Provider failure does not corrupt business record; failure is recorded
$pdoF = db();
$txF = new PdoTransactionManager($pdoF);
$emailLogsF = new EmailLogRepository($pdoF);
$pushDeliveriesF = new PushDeliveryRepository($pdoF);
$pushSubsF = new PushSubscriptionRepository($pdoF);
$notifRepoF = new PdoNotificationRepository($pdoF);
$fakeMailF = new FakeMailTransport();
$fakeMailF->results[] = DeliveryResult::permanent('provider_error', 'bad request');
$emailJobF = new SendEmailJob($emailLogsF, $mailSettings, new EmailTemplateService(), $fakeMailF, $clock);
$pushJobF = new SendPushNotificationJob($pushDeliveriesF, $pushSubsF, $notifRepoF, $pushSettings, new FakePushTransport(), $clock);
$syncDispatcherF = new SyncJobDispatcher($txF, $clock, $queueSettingsSync, $emailJobF, $pushJobF, $emailLogsF, $pushDeliveriesF);
$emailServiceF = new EmailService($emailLogsF, $syncDispatcherF, $mailSettings, $queueSettingsSync, new EmailTemplateService(), $txF, $clock);
$resultF = $emailServiceF->queue([
    'email_type' => 'test',
    'template' => 'test',
    'recipient_email' => 'user@example.com',
    'subject' => 'Hello',
    'template_data' => ['headline' => 'Hi', 'message' => 'Body'],
    'idempotency_key' => 'sync-fail-1',
]);
$logF = $emailLogsF->find($resultF['email_log_id']);
$check(is_array($logF) && $logF['status'] === 'failed', 'provider failure recorded as failed (no corruption)');
$check($resultF['status'] === 'failed', 'EmailService returns failed status after sync provider failure');

// G. Duplicate submission does not duplicate delivery
$pdoG = db();
$txG = new PdoTransactionManager($pdoG);
$emailLogsG = new EmailLogRepository($pdoG);
$pushDeliveriesG = new PushDeliveryRepository($pdoG);
$pushSubsG = new PushSubscriptionRepository($pdoG);
$notifRepoG = new PdoNotificationRepository($pdoG);
$fakeMailG = new FakeMailTransport();
$emailJobG = new SendEmailJob($emailLogsG, $mailSettings, new EmailTemplateService(), $fakeMailG, $clock);
$pushJobG = new SendPushNotificationJob($pushDeliveriesG, $pushSubsG, $notifRepoG, $pushSettings, new FakePushTransport(), $clock);
$syncDispatcherG = new SyncJobDispatcher($txG, $clock, $queueSettingsSync, $emailJobG, $pushJobG, $emailLogsG, $pushDeliveriesG);
$emailServiceG = new EmailService($emailLogsG, $syncDispatcherG, $mailSettings, $queueSettingsSync, new EmailTemplateService(), $txG, $clock);
$payloadG = [
    'email_type' => 'test', 'template' => 'test', 'recipient_email' => 'user@example.com',
    'subject' => 'Hello', 'template_data' => ['headline' => 'Hi', 'message' => 'Body'], 'idempotency_key' => 'dup-email-1',
];
$r1 = $emailServiceG->queue($payloadG);
$r2 = $emailServiceG->queue($payloadG);
$check($r1['duplicate'] === false && $r2['duplicate'] === true, 'duplicate email queue request is deduped');
$check(count($fakeMailG->sent) === 1, 'duplicate email is not sent twice');

// H. Existing pending DB jobs remain untouched by sync dispatcher
$pdoH = db();
$txH = new PdoTransactionManager($pdoH);
$emailLogsH = new EmailLogRepository($pdoH);
$pushDeliveriesH = new PushDeliveryRepository($pdoH);
$pushSubsH = new PushSubscriptionRepository($pdoH);
$notifRepoH = new PdoNotificationRepository($pdoH);
$fakeMailH = new FakeMailTransport();
$emailJobH = new SendEmailJob($emailLogsH, $mailSettings, new EmailTemplateService(), $fakeMailH, $clock);
$pushJobH = new SendPushNotificationJob($pushDeliveriesH, $pushSubsH, $notifRepoH, $pushSettings, new FakePushTransport(), $clock);
$syncDispatcherH = new SyncJobDispatcher($txH, $clock, $queueSettingsSync, $emailJobH, $pushJobH, $emailLogsH, $pushDeliveriesH);
// Seed an existing pending DB job (legacy/manual) that should not be touched.
$pdoH->exec("INSERT INTO jobs (queue, job_type, payload, status, attempts, max_attempts, available_at, dedupe_key, created_at, updated_at) VALUES ('notifications','email.send','{\"email_log_id\":999}', 'pending',0,3,'2026-01-01 00:00:00','old:1','2026-01-01 00:00:00','2026-01-01 00:00:00')");
$syncDispatcherH->enqueue('notifications', 'email.send', ['email_log_id' => 999999], 'noop', $now, 3); // will fail to find log, but should not touch old row
$old = $pdoH->query("SELECT status, attempts FROM jobs WHERE dedupe_key='old:1'")->fetch(PDO::FETCH_ASSOC);
$check(is_array($old) && $old['status'] === 'pending' && (int)$old['attempts'] === 0, 'sync dispatcher does not touch unrelated existing pending DB jobs');

// I. DB mode still queues (no immediate send)
$pdoI = db();
$txI = new PdoTransactionManager($pdoI);
$emailLogsI = new EmailLogRepository($pdoI);
$fakeMailI = new FakeMailTransport();
$dbQueueI = new DatabaseQueue($pdoI, $queueSettingsDb);
$emailServiceI = new EmailService($emailLogsI, $dbQueueI, $mailSettings, $queueSettingsDb, new EmailTemplateService(), $txI, $clock);
$resultI = $emailServiceI->queue([
    'email_type' => 'test', 'template' => 'test', 'recipient_email' => 'user@example.com',
    'subject' => 'Hello', 'template_data' => ['headline' => 'Hi', 'message' => 'Body'], 'idempotency_key' => 'db-email-1',
]);
$jobsI = (int) $pdoI->query('SELECT COUNT(*) FROM jobs')->fetchColumn();
$check(count($fakeMailI->sent) === 0 && $jobsI === 1 && $resultI['status'] === 'queued', 'database mode still queues email without sending immediately');

// J. Password reset source remains direct (no queue dispatch)
$resetSrc = file_get_contents(BASE_PATH . '/app/Services/PasswordResetService.php');
$check(is_string($resetSrc) && !str_contains($resetSrc, 'JobDispatcherInterface') && !str_contains($resetSrc, 'enqueue('), 'PasswordResetService remains direct (no queue dispatch)');
$check(is_string($resetSrc) && str_contains($resetSrc, "Sends a 6-digit password reset code"), 'PasswordResetService code flow still present');

// K. Worker sync-mode guard exists
$workerSrc = file_get_contents(BASE_PATH . '/bin/worker.php');
$check(is_string($workerSrc) && str_contains($workerSrc, "QUEUE_CONNECTION=sync") && str_contains($workerSrc, 'no queued jobs were claimed'), 'worker exits safely when QUEUE_CONNECTION=sync');

echo PHP_EOL . ($fail === 0 ? 'PASS' : "FAIL ($fail)") . PHP_EOL;
exit($fail === 0 ? 0 : 1);





