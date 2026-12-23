<?php
declare(strict_types=1);

/**
 * php tests/verify_mail.php
 * Offline checks for the Brevo email integration and the database-backed job queue.
 * Uses in-memory SQLite + a fake MailTransportInterface + an injectable HTTP seam: no network, no real email, no API key needed.
 */
define('BASE_PATH', dirname(__DIR__));
ini_set('error_log', sys_get_temp_dir() . '/itams-verify-mail.log');
require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/autoload.php';

use Itams\Contracts\ClockInterface;
use Itams\Contracts\MailTransportInterface;
use Itams\Exceptions\Mail\MailConfigurationException;
use Itams\Exceptions\ValidationException;
use Itams\Infrastructure\PdoTransactionManager;
use Itams\Jobs\SendEmailJob;
use Itams\Mail\BrevoMailer;
use Itams\Mail\DeliveryResult;
use Itams\Mail\EmailMessage;
use Itams\Mail\EmailTemplateService;
use Itams\Mail\MailSettings;
use Itams\Queue\DatabaseQueue;
use Itams\Queue\JobResult;
use Itams\Queue\QueueSettings;
use Itams\Queue\Worker;
use Itams\Repositories\EmailLogRepository;
use Itams\Services\Mail\EmailService;

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) {
        $fail++;
    }
};

// ---------- fakes / helpers ----------
final class TestClock implements ClockInterface
{
    public function __construct(public DateTimeImmutable $at)
    {
    }
    public function now(): DateTimeImmutable { return $this->at; }
    public function today(): string { return $this->at->format('Y-m-d'); }
    public function advance(int $seconds): void { $this->at = $this->at->modify('+' . $seconds . ' seconds'); }
}

final class FakeTransport implements MailTransportInterface
{
    /** @var list<array{message:EmailMessage,mode:string}> */
    public array $sent = [];
    /** @var list<DeliveryResult> */
    public array $results = [];
    public function send(EmailMessage $message, string $deliveryMode): DeliveryResult
    {
        $this->sent[] = ['message' => $message, 'mode' => $deliveryMode];
        return array_shift($this->results) ?? DeliveryResult::accepted('brevo-msg-1');
    }
}

final class ThrowingHandler
{
    public function handle(array $job, string $nowUtc): JobResult
    {
        throw new RuntimeException('simulated handler bug');
    }
}

function mailSettings(array $o = []): MailSettings
{
    return new MailSettings(
        $o['driver'] ?? 'brevo',
        $o['enabled'] ?? true,
        $o['mode'] ?? 'sandbox',
        $o['apiKey'] ?? 'test-api-key-SECRET',
        $o['fromAddress'] ?? 'sender@itams.test',
        $o['fromName'] ?? 'ITAMS',
        $o['testRecipient'] ?? 'dev@itams.test',
        $o['connectTimeout'] ?? 5,
        $o['requestTimeout'] ?? 10,
        $o['appUrl'] ?? 'http://localhost:8080',
        $o['logRetentionDays'] ?? 90,
    );
}

function queueSettings(array $o = []): QueueSettings
{
    return new QueueSettings(
        $o['connection'] ?? 'database',
        $o['queue'] ?? 'emails',
        $o['maxAttempts'] ?? 3,
        $o['sleepSeconds'] ?? 1,
        $o['retryAfterSeconds'] ?? 120,
        $o['backoffSeconds'] ?? [30, 120],
        $o['workerMaxJobs'] ?? 100,
        $o['workerMaxRuntime'] ?? 3600,
    );
}

/** @param list<array<string,mixed>> $captured */
function fakeHttp(array &$captured, array $response): callable
{
    return static function (string $json, array $headers) use (&$captured, $response): array {
        $captured[] = ['json' => $json, 'headers' => $headers];
        return $response + ['headers' => []];
    };
}

function ok201(string $id = 'brevo-001'): array
{
    return ['status' => 201, 'body' => json_encode(['messageId' => $id]), 'errno' => 0, 'error' => '', 'headers' => []];
}

// ---------- A. Brevo mailer ----------
$captured = [];
$prod = mailSettings(['mode' => 'production', 'appUrl' => 'https://itams.example.com']);
$r = (new BrevoMailer($prod, fakeHttp($captured, ok201('brevo-001'))))->send(
    new EmailMessage('camille@itams.test', 'Camille Reyes', 'Asset assigned', '<p>Hello</p>'), 'production'
);
$payload = json_decode($captured[0]['json'] ?? '{}', true);
$check($r->isAccepted() && $r->providerMessageId === 'brevo-001', 'production: HTTP 201 + messageId -> accepted');
$check(($payload['sender'] ?? null) === ['name' => 'ITAMS', 'email' => 'sender@itams.test']
    && ($payload['to'][0]['email'] ?? '') === 'camille@itams.test' && ($payload['subject'] ?? '') === 'Asset assigned'
    && ($payload['htmlContent'] ?? '') === '<p>Hello</p>' && !isset($payload['headers']),
    'production payload has sender, to, subject, htmlContent and no sandbox header');
$check(in_array('api-key: test-api-key-SECRET', $captured[0]['headers'] ?? [], true)
    && in_array('content-type: application/json', $captured[0]['headers'] ?? [], true)
    && in_array('accept: application/json', $captured[0]['headers'] ?? [], true),
    'request sends accept/content-type/api-key headers');

$captured = [];
$m = new BrevoMailer(mailSettings(), fakeHttp($captured, ok201('brevo-sbx')));
$r = $m->send(new EmailMessage('camille@itams.test', 'Camille', 'Test', '<p>x</p>'), 'sandbox');
$payload = json_decode($captured[0]['json'] ?? '{}', true);
$check($r->isAccepted() && ($payload['headers']['X-Sib-Sandbox'] ?? '') === 'drop', 'sandbox mode adds X-Sib-Sandbox: drop inside payload headers');

$captured = [];
$dev = mailSettings(['mode' => 'development', 'testRecipient' => 'dev@itams.test']);
$r = (new BrevoMailer($dev, fakeHttp($captured, ok201('brevo-dev'))))->send(
    new EmailMessage('real.employee@itams.test', 'Real Employee', 'Asset assigned', '<p>x</p>'), 'development'
);
$payload = json_decode($captured[0]['json'] ?? '{}', true);
$check($r->isAccepted() && ($payload['to'][0]['email'] ?? '') === 'dev@itams.test'
    && str_starts_with((string) ($payload['subject'] ?? ''), '[DEV] ')
    && !str_contains($captured[0]['json'] ?? '', 'real.employee@itams.test'),
    'development mode redirects to MAIL_TEST_RECIPIENT, prefixes subject, never leaks the real recipient');

$captured = [];
$m = new BrevoMailer(mailSettings(), fakeHttp($captured, ok201()));
$r = $m->send(new EmailMessage('not-an-email', 'X', 'Test', '<p>x</p>'), 'sandbox');
$check($r->outcome === DeliveryResult::PERMANENT && $r->errorCode === 'invalid_recipient' && $captured === [], 'invalid recipient -> permanent, no request made');
$r = $m->send(new EmailMessage('a@b.test', 'X', '', '<p>x</p>'), 'sandbox');
$check($r->outcome === DeliveryResult::PERMANENT && $r->errorCode === 'invalid_subject', 'missing subject -> permanent');
$r = $m->send(new EmailMessage('a@b.test', 'X', "Hi\r\nBcc: victim@evil.test", '<p>x</p>'), 'sandbox');
$check($r->outcome === DeliveryResult::PERMANENT && $r->errorCode === 'invalid_subject', 'subject with CR/LF (header injection) -> permanent');

$captured = [];
$r = (new BrevoMailer(mailSettings(['apiKey' => '']), fakeHttp($captured, ok201())))->send(new EmailMessage('a@b.test', 'X', 'Test', '<p>x</p>'), 'sandbox');
$check($r->outcome === DeliveryResult::PERMANENT && $r->errorCode === 'config_invalid' && str_contains($r->message, 'BREVO_API_KEY') && $captured === [], 'missing API key -> permanent config error, no request made');
$r = (new BrevoMailer(mailSettings(), fakeHttp($captured, ok201())))->send(new EmailMessage('a@b.test', 'X', 'Test', '<p>x</p>'), 'production');
$check($r->outcome === DeliveryResult::PERMANENT && str_contains($r->message, 'changed'), 'mode mismatch between stored job mode and current MAIL_MODE -> permanent');
$r = (new BrevoMailer(mailSettings(), fakeHttp($captured, ok201())))->send(new EmailMessage('a@b.test', 'X', 'Test', '<p>x</p>'), 'staging');
$check($r->outcome === DeliveryResult::PERMANENT && $r->errorCode === 'config_invalid', 'unknown delivery mode -> permanent');
$r = (new BrevoMailer(mailSettings(['mode' => 'production']), fakeHttp($captured, ok201())))->send(new EmailMessage('a@b.test', 'X', 'Test', '<p>x</p>'), 'production');
$check($r->outcome === DeliveryResult::PERMANENT && str_contains($r->message, 'APP_URL'), 'production with localhost APP_URL -> permanent');
$r = (new BrevoMailer(mailSettings(['mode' => 'development', 'testRecipient' => '']), fakeHttp($captured, ok201())))->send(new EmailMessage('a@b.test', 'X', 'Test', '<p>x</p>'), 'development');
$check($r->outcome === DeliveryResult::PERMANENT && str_contains($r->message, 'MAIL_TEST_RECIPIENT'), 'development without test recipient -> permanent');

$networkCases = [
    ['201 without message id', ['status' => 201, 'body' => '{"oops":true}', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::UNCERTAIN, 'accepted_without_id'],
    ['201 invalid JSON', ['status' => 201, 'body' => 'not json', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::UNCERTAIN, 'accepted_without_id'],
    ['HTTP 400', ['status' => 400, 'body' => '{"message":"<b>bad</b> payload"}', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::PERMANENT, 'bad_request'],
    ['HTTP 401', ['status' => 401, 'body' => '{"message":"Key not found"}', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::PERMANENT, 'auth_failed'],
    ['HTTP 403', ['status' => 403, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::PERMANENT, 'forbidden'],
    ['HTTP 404', ['status' => 404, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::PERMANENT, 'not_found'],
    ['HTTP 422', ['status' => 422, 'body' => '{"message":"bad"}', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::PERMANENT, 'unprocessable'],
    ['HTTP 429', ['status' => 429, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => ['Retry-After' => '45']], DeliveryResult::RETRYABLE, 'rate_limited'],
    ['HTTP 500', ['status' => 500, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::RETRYABLE, 'provider_error'],
    ['HTTP 503', ['status' => 503, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []], DeliveryResult::RETRYABLE, 'provider_error'],
    ['cURL timeout', ['status' => 0, 'body' => '', 'errno' => CURLE_OPERATION_TIMEDOUT, 'error' => 'timed out', 'headers' => []], DeliveryResult::UNCERTAIN, 'request_timeout'],
    ['cURL cannot connect', ['status' => 0, 'body' => '', 'errno' => CURLE_COULDNT_CONNECT, 'error' => 'connect failed', 'headers' => []], DeliveryResult::RETRYABLE, 'connection_failed'],
    ['cURL receive error', ['status' => 0, 'body' => '', 'errno' => CURLE_RECV_ERROR, 'error' => 'recv', 'headers' => []], DeliveryResult::UNCERTAIN, 'transport_interrupted'],
    ['cURL TLS error', ['status' => 0, 'body' => '', 'errno' => CURLE_SSL_CONNECT_ERROR, 'error' => 'ssl', 'headers' => []], DeliveryResult::PERMANENT, 'tls_error'],
];
foreach ($networkCases as [$label, $resp, $outcome, $code]) {
    $cap = [];
    $res = (new BrevoMailer(mailSettings(), fakeHttp($cap, $resp)))->send(new EmailMessage('a@b.test', 'X', 'Test', '<p>x</p>'), 'sandbox');
    $check($res->outcome === $outcome && $res->errorCode === $code, 'network: ' . $label . ' -> ' . $outcome . ' (' . $code . ')');
    if ($label === 'HTTP 400') {
        $check($res->message === 'bad payload', 'provider error message is sanitised (HTML stripped, bounded)');
    }
    if ($label === 'HTTP 429') {
        $check($res->retryAfterSeconds === 45, 'HTTP 429 honours Retry-After seconds');
    }
}

$cap = [];
$leaky = ['status' => 400, 'body' => json_encode(['message' => 'bad key test-api-key-SECRET here']), 'errno' => 0, 'error' => '', 'headers' => []];
$res = (new BrevoMailer(mailSettings(), fakeHttp($cap, $leaky)))->send(new EmailMessage('a@b.test', 'X', 'Test', '<p>x</p>'), 'sandbox');
$check(!str_contains($res->message, 'test-api-key-SECRET'), 'provider error message redacts the API key');

$templates = new EmailTemplateService();
$html = $templates->render('test', ['recipient_name' => '<script>alert(1)</script>', 'mode' => 'sandbox', 'sent_at' => '2026-12-21 10:00:00 UTC'], 'https://itams.example.com', 'Brevo test');
$check(str_contains($html, '&lt;script&gt;') && !str_contains($html, '<script>alert(1)</script>') && str_contains($html, 'Brevo test') && str_contains($html, 'href="https://itams.example.com"'), 'template renders layout with escaped dynamic data and absolute APP_URL');
$rejected = false;
try {
    $templates->render('../../etc/passwd', [], 'https://itams.example.com');
} catch (MailConfigurationException $e) {
    $rejected = true;
}
$check($rejected, 'unknown/unsafe template name rejected by the allowlist');

// ---------- wire a disposable SQLite database ----------
$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$pdo->exec('PRAGMA foreign_keys = ON');
$pdo->exec((string) file_get_contents(__DIR__ . '/fixtures/sqlite_schema.sql'));
$pdo->exec("INSERT INTO locations VALUES ('LOC-01','Main Office','Site',NULL)");
$pdo->exec("INSERT INTO departments VALUES ('DEP-01','Information Technology','LOC-01',1)");
$pdo->exec("INSERT INTO employees VALUES
 ('EMP-000001','Adrian Mendoza','DEP-01','IT Manager','adrian@itams.test',NULL,NULL,'active','2020-01-15'),
 ('EMP-000002','Joshua Garcia','DEP-01','IT Staff','joshua@itams.test',NULL,NULL,'active','2021-03-01')");

$clock = new TestClock(new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC')));
$tx = new PdoTransactionManager($pdo);
$logs = new EmailLogRepository($pdo);
$count = static fn (string $sql): int => (int) $pdo->query($sql)->fetchColumn();
$reset = static function () use ($pdo): void {
    $pdo->exec('DELETE FROM jobs');
    $pdo->exec('DELETE FROM failed_jobs');
    $pdo->exec('DELETE FROM email_logs');
};
$seq = 0;
$input = static function (array $o = []) use (&$seq): array {
    $seq++;
    return $o + [
        'email_type' => 'assignment-reminder',
        'template' => 'test',
        'recipient_email' => 'joshua@itams.test',
        'recipient_name' => 'Joshua Garcia',
        'employee_id' => 'EMP-000002',
        'subject' => 'Reminder: acknowledge your equipment',
        'template_data' => ['recipient_name' => 'Joshua', 'mode' => 'sandbox'],
        'idempotency_key' => 'test-event-' . $seq,
    ];
};
$pipeline = static function (MailSettings $ms, ?QueueSettings $qs = null, ?FakeTransport $transport = null) use ($pdo, $clock, $tx, $logs): array {
    $qs ??= queueSettings();
    $transport ??= new FakeTransport();
    $queue = new DatabaseQueue($pdo, $qs);
    $service = new EmailService($logs, $queue, $ms, $qs, new EmailTemplateService(), $tx, $clock);
    $job = new SendEmailJob($logs, $ms, new EmailTemplateService(), $transport, $clock);
    $worker = new Worker($queue, $qs, [SendEmailJob::TYPE => $job], $clock);
    return ['queue' => $queue, 'service' => $service, 'transport' => $transport, 'worker' => $worker, 'job' => $job];
};

// ---------- B. Queue + EmailService + SendEmailJob + Worker ----------
$reset();
$p = $pipeline(mailSettings());
$out = $p['service']->queue($input());
$check($out['status'] === 'queued' && $out['duplicate'] === false && $out['email_log_id'] > 0, 'queue() inserts an email_log and job, returns queued');
$check($count("SELECT COUNT(*) FROM email_logs WHERE status='queued' AND attempts=0 AND delivery_mode='sandbox'") === 1
    && $count("SELECT COUNT(*) FROM jobs WHERE status='pending' AND job_type='email.send' AND queue='emails'") === 1, 'email_log queued + job pending in the same flow');
$jobRow = $pdo->query('SELECT payload, dedupe_key FROM jobs')->fetch();
$payloadKeys = array_keys((array) json_decode((string) $jobRow['payload'], true));
$check($payloadKeys === ['email_log_id'] && !str_contains((string) $jobRow['payload'], 'joshua@itams.test'), 'job payload holds only email_log_id (no recipient, body or secret)');

$dup = $p['service']->queue($input(['idempotency_key' => (string) $pdo->query('SELECT idempotency_key FROM email_logs')->fetchColumn()]));
$check($dup['duplicate'] === true && $dup['email_log_id'] === $out['email_log_id']
    && $count('SELECT COUNT(*) FROM email_logs') === 1 && $count('SELECT COUNT(*) FROM jobs') === 1, 'duplicate idempotency key returns the existing email, no second job');

$stats = $p['worker']->run(['once' => true]);
$log = $pdo->query('SELECT * FROM email_logs')->fetch();
$check($stats['processed'] === 1 && $stats['succeeded'] === 1 && $count('SELECT COUNT(*) FROM jobs') === 0, 'worker claims and completes the job');
$check($log['status'] === 'sandbox' && $log['provider_message_id'] === 'brevo-msg-1' && $log['accepted_at'] === '2026-12-21 10:00:00' && (int) $log['attempts'] === 1,
    'sandbox success records status=sandbox, provider id, accepted_at, attempts');
$check(count($p['transport']->sent) === 1 && $p['transport']->sent[0]['mode'] === 'sandbox'
    && str_contains($p['transport']->sent[0]['message']->html, 'Brevo transactional email integration'), 'transport received rendered test template in sandbox mode');

$empty = $p['worker']->run(['once' => true]);
$check($empty['processed'] === 0 && $empty['succeeded'] === 0, 'empty queue: worker returns without work');

// direct queue claim / release / token guard
$q = $p['queue'];
$jobId = $q->enqueue('emails', 'email.send', ['email_log_id' => 999], null, '2026-12-21 10:00:00', 3);
$claimed = $q->claim('emails', 'worker-a', 'token-a', '2026-12-21 10:00:00');
$check($claimed !== null && $claimed['id'] === $jobId && $claimed['attempts'] === 1, 'claim reserves the job and increments attempts');
$check($q->claim('emails', 'worker-b', 'token-b', '2026-12-21 10:00:00') === null, 'second worker cannot claim the same job');
$check($q->complete($jobId, 'wrong-token') === false && $count("SELECT COUNT(*) FROM jobs WHERE id=$jobId") === 1, 'settlement with a wrong reservation token is refused');
$check($q->release($jobId, 'token-a', '2026-12-21 10:05:00', '2026-12-21 10:00:00') === true
    && $count("SELECT COUNT(*) FROM jobs WHERE id=$jobId AND status='pending' AND reservation_token IS NULL") === 1, 'retryable release returns the job to pending with a future available_at');
$check($q->claim('emails', 'worker-a', 'token-c', '2026-12-21 10:00:00') === null, 'job is not claimable before available_at');
$claimed2 = $q->claim('emails', 'worker-a', 'token-c', '2026-12-21 10:05:00');
$check($claimed2 !== null && $claimed2['attempts'] === 2 && $q->complete($jobId, 'token-c') === true, 'job becomes claimable at available_at (attempts=2) and completes with the new token');

$check($q->countPending('emails') === 0, 'queue is empty again');

// retry backoff, provider Retry-After, max attempts -> failed_jobs
$reset();
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
$transport = new FakeTransport();
$transport->results = [DeliveryResult::retryable('rate_limited', 'slow down', 45)];
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$stats = $p['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$avail = (string) $pdo->query('SELECT available_at FROM jobs')->fetchColumn();
$check($stats['retried'] === 1 && $log['status'] === 'retrying' && $avail === '2026-12-21 10:00:45', 'retryable failure marks retrying and honours provider Retry-After (45s)');

$settings = queueSettings();
$d1 = $settings->retryDelaySeconds(1, 0);
$d2 = $settings->retryDelaySeconds(2, 0);
$d3 = $settings->retryDelaySeconds(3, 0);
$check($d1 >= 24 && $d1 <= 36 && $d2 >= 96 && $d2 <= 144 && $d3 >= 96 && $d3 <= 144 && $settings->retryDelaySeconds(1, 500) === 500 && $settings->retryDelaySeconds(1, 5000) === 900,
    'backoff is ~30s then ~120s with jitter; provider Retry-After is capped at 15 minutes');

$reset();
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
$transport = new FakeTransport();
$transport->results = [
    DeliveryResult::retryable('provider_error', 'temporary 1'),
    DeliveryResult::retryable('provider_error', 'temporary 2'),
    DeliveryResult::retryable('provider_error', 'temporary 3'),
];
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$jobIdBefore = (int) $pdo->query('SELECT id FROM jobs')->fetchColumn();
$s1 = $p['worker']->run(['once' => true]);
$clock->advance(60);
$s2 = $p['worker']->run(['once' => true]);
$clock->advance(300);
$s3 = $p['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$failed = $pdo->query('SELECT * FROM failed_jobs')->fetch();
$check($s1['retried'] === 1 && $s2['retried'] === 1 && $s3['failed'] === 1 && $stats['retried'] === 1, 'retryable failures are retried up to max attempts then failed');
$check($log['status'] === 'failed' && $failed !== false && $failed['error_code'] === 'provider_error'
    && (int) $failed['attempts'] === 3 && (int) $failed['original_job_id'] === $jobIdBefore
    && $count('SELECT COUNT(*) FROM jobs') === 0 && count($transport->sent) === 3, 'final failure moves the job to failed_jobs and marks email_logs failed (3 sends)');

$reset();
$transport = new FakeTransport();
$transport->results = [DeliveryResult::permanent('bad_request', 'invalid recipient for provider')];
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$stats = $p['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$check($stats['failed'] === 1 && $log['status'] === 'failed' && $log['error_code'] === 'bad_request'
    && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='bad_request'") === 1
    && $count('SELECT COUNT(*) FROM jobs') === 0 && count($transport->sent) === 1, 'permanent failure is never retried and is recorded in failed_jobs');

$reset();
$transport = new FakeTransport();
$transport->results = [DeliveryResult::uncertain('request_timeout', 'timeout after send')];
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$stats = $p['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$check($stats['uncertain'] === 1 && $log['status'] === 'uncertain' && $count('SELECT COUNT(*) FROM jobs') === 0
    && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='request_timeout'") === 1 && count($transport->sent) === 1,
    'uncertain delivery is recorded as uncertain, moved to failed_jobs, and never retried');

$reset();
$p = $pipeline(mailSettings());
$p['queue']->enqueue('emails', 'evil.exec', ['x' => 1], null, '2026-12-21 10:00:00', 3);
$stats = $p['worker']->run(['once' => true]);
$check($stats['failed'] === 1 && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='unsupported_job_type'") === 1 && $count('SELECT COUNT(*) FROM jobs') === 0,
    'unknown job type is rejected by the handler allowlist');

$reset();
$p = $pipeline(mailSettings());
$q2 = $p['queue'];
$q2->enqueue('emails', 'boom.job', [], null, '2026-12-21 10:00:00', 3);
$boomWorker = new Worker($q2, queueSettings(), ['boom.job' => new ThrowingHandler()], $clock);
$stats = $boomWorker->run(['once' => true]);
$check($stats['retried'] === 1 && $count("SELECT COUNT(*) FROM jobs WHERE status='pending'") === 1, 'unexpected handler exception is retried with bounded attempts');

// stale reservation recovery
$reset();
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
$transport = new FakeTransport();
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$pdo->exec("UPDATE jobs SET status='reserved', reserved_at='2026-12-21 09:00:00', reserved_by='dead-worker', reservation_token='stale-token', attempts=1");
$stats = $p['worker']->run(['once' => true]);
$check($stats['recovered'] === 1 && $stats['processed'] === 0 && $count("SELECT COUNT(*) FROM jobs WHERE status='pending' AND reservation_token IS NULL") === 1
    && count($transport->sent) === 0, 'stale reservation with an unsent email is released (not sent, not counted as processed)');
$clock->advance(60);
$stats = $p['worker']->run(['once' => true]);
$check($stats['processed'] === 1 && $stats['succeeded'] === 1 && $logs->find($out['email_log_id'])['status'] === 'sandbox', 'released job is picked up on the next run');

$reset();
$transport = new FakeTransport();
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$pdo->exec("UPDATE jobs SET status='reserved', reserved_at='2026-12-21 09:00:00', reserved_by='dead-worker', reservation_token='stale-token', attempts=1");
$pdo->exec("UPDATE email_logs SET status='processing', processing_at='2026-12-21 09:00:00', attempts=1 WHERE id=" . $out['email_log_id']);
$stats = $p['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$check($stats['recovered'] === 1 && $stats['uncertain'] === 1 && $log['status'] === 'uncertain'
    && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='delivery_uncertain'") === 1
    && $count('SELECT COUNT(*) FROM jobs') === 0 && count($transport->sent) === 0,
    'stale reservation whose email may already have been sent becomes uncertain and is never resent');

$reset();
$transport = new FakeTransport();
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$pdo->exec("UPDATE email_logs SET status='sandbox', accepted_at='2026-12-21 09:00:00' WHERE id=" . $out['email_log_id']);
$pdo->exec("UPDATE jobs SET status='reserved', reserved_at='2026-12-21 09:00:00', reserved_by='dead-worker', reservation_token='stale-token', attempts=1");
$stats = $p['worker']->run(['once' => true]);
$check($stats['recovered'] === 1 && $stats['succeeded'] === 1 && $count('SELECT COUNT(*) FROM jobs') === 0 && count($transport->sent) === 0,
    'stale job for an already-finished email is cleaned up without sending again');

// ---------- C. Database consistency / transactions ----------
$reset();
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
$transport = new FakeTransport();
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$threw = false;
try {
    $tx->run(function () use ($p, $input): void {
        $p['service']->queue($input());
        throw new RuntimeException('business change failed');
    });
} catch (RuntimeException $e) {
    $threw = true;
}
$check($threw && $count('SELECT COUNT(*) FROM email_logs') === 0 && $count('SELECT COUNT(*) FROM jobs') === 0,
    'business transaction rollback also rolls back the email log and job (no email for a failed change)');

$outside = null;
$tx->run(function () use ($p, $input, &$outside): void {
    $outside = $p['service']->queue($input());
});
$check($outside !== null && $outside['status'] === 'queued' && $count('SELECT COUNT(*) FROM email_logs') === 1 && $count('SELECT COUNT(*) FROM jobs') === 1,
    'business transaction commit keeps both the email log and the job');

$reset();
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
$transport = new FakeTransport();
$prodSettings = mailSettings(['mode' => 'production', 'appUrl' => 'https://itams.example.com']);
$p = $pipeline($prodSettings, queueSettings(), $transport);
$out = $p['service']->queue($input());
$stats = $p['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$check($log['status'] === 'accepted' && $log['delivery_mode'] === 'production'
    && $transport->sent[0]['mode'] === 'production' && $transport->sent[0]['message']->toEmail === 'joshua@itams.test'
    && $stats['succeeded'] === 1, 'production success records accepted (not delivered) and sends to the authorised recipient');

$reset();
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
$transport = new FakeTransport();
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$prodPipeline = $pipeline($prodSettings, queueSettings(), $transport);
$stats = $prodPipeline['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$check($stats['failed'] === 1 && $log['status'] === 'failed' && $log['error_code'] === 'mode_mismatch'
    && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='mode_mismatch'") === 1 && count($transport->sent) === 0,
    'sandbox email cannot be sent by a production worker after an environment change (mode_mismatch, no provider call)');

$reset();
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
$transport = new FakeTransport();
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$pdo->exec("UPDATE email_logs SET template='evil-template' WHERE id=" . $out['email_log_id']);
$stats = $p['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$check($stats['failed'] === 1 && $log['status'] === 'failed' && $log['error_code'] === 'unknown_template' && count($transport->sent) === 0,
    'a tampered template name in the database is rejected at processing time');

$reset();
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
$transport = new FakeTransport();
$p = $pipeline(mailSettings(), queueSettings(), $transport);
$out = $p['service']->queue($input());
$pdo->exec("CREATE TRIGGER fail_accept BEFORE UPDATE OF status ON email_logs WHEN NEW.status IN ('sandbox','accepted') BEGIN SELECT RAISE(ABORT,'db down'); END");
$stats = $p['worker']->run(['once' => true]);
$pdo->exec('DROP TRIGGER fail_accept');
$log = $logs->find($out['email_log_id']);
$check(count($transport->sent) === 1 && $log['status'] === 'processing' && $stats['retried'] === 1
    && $count("SELECT COUNT(*) FROM jobs WHERE status='pending'") === 1,
    'provider acceptance followed by a database failure leaves the email processing and the job retryable');
$pdo->exec("UPDATE jobs SET status='reserved', reserved_at='2026-12-21 09:00:00', reserved_by='dead-worker', reservation_token='stale-token'");
$stats = $p['worker']->run(['once' => true]);
$log = $logs->find($out['email_log_id']);
$check($log['status'] === 'uncertain' && count($transport->sent) === 1 && $stats['recovered'] === 1
    && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='delivery_uncertain'") === 1,
    'the interrupted acceptance is recovered as uncertain and is NOT sent a second time');

// ---------- D. Validation and security ----------
$reset();
$p = $pipeline(mailSettings());
$badCases = [
    ['recipient_email' => 'not-an-email'],
    ['subject' => "Hi\r\nBcc: victim@evil.test"],
    ['template' => '../../evil'],
    ['idempotency_key' => ''],
    ['email_type' => 'Bad Type!'],
    ['template_data' => ['blob' => str_repeat('x', 20000)]],
];
foreach ($badCases as $bad) {
    $caught = null;
    try {
        $p['service']->queue($input($bad));
    } catch (ValidationException $e) {
        $caught = array_keys($e->fields())[0] ?? '';
    }
    $check($caught !== null && $caught === array_key_first($bad), 'queue validation refuses invalid ' . array_key_first($bad) . ' (' . ($caught ?? 'no error') . ')');
}
$check($count('SELECT COUNT(*) FROM email_logs') === 0 && $count('SELECT COUNT(*) FROM jobs') === 0, 'refused inputs create no email log and no job');

$disabled = $pipeline(mailSettings(['enabled' => false]));
$msg = '';
try {
    $disabled['service']->queue($input());
} catch (MailConfigurationException $e) {
    $msg = $e->getMessage();
}
$check(str_contains($msg, 'MAIL_ENABLED') && !str_contains($msg, 'test-api-key-SECRET') && $count('SELECT COUNT(*) FROM email_logs') === 0,
    'MAIL_ENABLED=false blocks queueing with a safe message (no credential leak)');

$reset();
$id1 = $logs->insertQueued([
    'employee_id' => null, 'recipient_email' => 'old1@itams.test', 'recipient_name' => null, 'email_type' => 'test',
    'template' => 'test', 'template_data' => '[]', 'subject' => 'Old 1', 'delivery_mode' => 'sandbox', 'idempotency_key' => 'old-1', 'queued_at' => '2020-01-01 00:00:00',
]);
$id2 = $logs->insertQueued([
    'employee_id' => null, 'recipient_email' => 'old2@itams.test', 'recipient_name' => null, 'email_type' => 'test',
    'template' => 'test', 'template_data' => '[]', 'subject' => 'Old 2', 'delivery_mode' => 'sandbox', 'idempotency_key' => 'old-2', 'queued_at' => '2020-01-01 00:00:00',
]);
$pdo->exec("UPDATE email_logs SET status='accepted', updated_at='2020-01-02 00:00:00' WHERE id=$id1");
$pdo->exec("UPDATE email_logs SET status='uncertain', updated_at='2020-01-02 00:00:00' WHERE id=$id2");
$pruned = $logs->pruneTerminalBefore('2026-12-01 00:00:00');
$check($pruned === 1 && $logs->find($id1) === null && $logs->find($id2) !== null, 'log pruning deletes old finished logs but keeps uncertain rows for reconciliation');

echo PHP_EOL . ($fail === 0 ? 'ALL MAIL AND QUEUE CHECKS PASSED' : "$fail CHECK(S) FAILED") . PHP_EOL;
exit($fail === 0 ? 0 : 1);
