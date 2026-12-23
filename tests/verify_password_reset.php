<?php
declare(strict_types=1);

/**
 * php tests/verify_password_reset.php
 * Offline checks for the forgot-password email template and the secure reset flow:
 * hashed single-use tokens, expiry, generic responses, synchronous (non-queued) delivery, no token in logs, password update.
 */
define('BASE_PATH', dirname(__DIR__));
ini_set('error_log', sys_get_temp_dir() . '/itams-verify-password-reset.log');
require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/autoload.php';

use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\MailTransportInterface;
use Itams\Exceptions\Mail\MailConfigurationException;
use Itams\Exceptions\ThrottledException;
use Itams\Exceptions\ValidationException;
use Itams\Infrastructure\NativePasswordHasher;
use Itams\Mail\DeliveryResult;
use Itams\Mail\EmailMessage;
use Itams\Mail\EmailTemplateService;
use Itams\Mail\MailSettings;
use Itams\Services\PasswordResetService;

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) { $fail++; }
};

final class TestClock implements ClockInterface
{
    public function __construct(public DateTimeImmutable $at) {}
    public function now(): DateTimeImmutable { return $this->at; }
    public function today(): string { return $this->at->format('Y-m-d'); }
    public function advance(int $seconds): void { $this->at = $this->at->modify('+' . $seconds . ' seconds'); }
}
final class FakeAuth implements AuthorizerInterface
{
    public function __construct(public bool $in = false) {}
    public function isAuthenticated(): bool { return $this->in; }
    public function can(string $c): bool { return $this->in; }
    public function authorize(string $c): void {}
    public function userId(): string { return ''; }
    public function userName(): string { return ''; }
    public function roleId(): string { return ''; }
    public function roleLabel(): string { return ''; }
    public function portalPrefix(): string { return ''; }
}
final class FakeTransport implements MailTransportInterface
{
    /** @var list<array{message:EmailMessage,mode:string}> */
    public array $sent = [];
    public ?DeliveryResult $next = null;
    public function send(EmailMessage $message, string $deliveryMode): DeliveryResult
    {
        $this->sent[] = ['message' => $message, 'mode' => $deliveryMode];
        return $this->next ?? DeliveryResult::accepted('brevo-reset-1');
    }
}

$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$pdo->exec('PRAGMA foreign_keys = ON');
$pdo->exec((string) file_get_contents(__DIR__ . '/fixtures/sqlite_schema.sql'));
$pdo->exec("INSERT INTO locations VALUES ('LOC-01','Main Office','Site',NULL)");
$pdo->exec("INSERT INTO departments VALUES ('DEP-01','Information Technology','LOC-01',1)");
$pdo->exec("INSERT INTO employees VALUES
 ('EMP-000001','Adrian Mendoza','DEP-01','IT Manager','adrian@itams.test',NULL,NULL,'active','2020-01-15'),
 ('EMP-000002','Joshua Garcia','DEP-01','IT Staff','joshua@itams.test',NULL,NULL,'active','2021-03-01'),
 ('EMP-000003','Camille Reyes','DEP-01','Accountant','camille@itams.test',NULL,NULL,'active','2022-06-01'),
 ('EMP-000004','Leaver Lee','DEP-01','Clerk','leaver@itams.test',NULL,NULL,'inactive','2019-02-02')");
$hasher = new NativePasswordHasher();
$hashAdrian = $hasher->hash('correct horse');
$pdo->exec("INSERT INTO users (id, employee_id, email, role_id, status, password_hash, last_login_at, created_at) VALUES
 ('USR-1','EMP-000001','adrian@itams.test','admin','Active','$hashAdrian','2026-12-20','2020-01-15')");
$pdo->exec("INSERT INTO users (id, employee_id, email, role_id, status, password_hash, last_login_at, created_at) VALUES
 ('USR-2','EMP-000002','joshua@itams.test','it_staff','Active',NULL,'2026-12-20','2021-03-01'),
 ('USR-3','EMP-000003','camille@itams.test','employee','Active','$hashAdrian','2026-12-20','2022-06-01'),
 ('USR-4','EMP-000004','leaver@itams.test','employee','Active','$hashAdrian','2026-12-20','2019-02-02')");

$container = require BASE_PATH . '/app/bootstrap.php';
$clock = new TestClock(new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC')));
$transport = new FakeTransport();
$mailSettings = new MailSettings('brevo', true, 'sandbox', 'test-key-value', 'sender@itams.test', 'ITAMS', 'dev@itams.test', 5, 10, 'https://itams.example.com', 90);
$container->instance(PDO::class, $pdo);
$container->instance(ClockInterface::class, $clock);
$container->instance(AuthorizerInterface::class, new FakeAuth(false));
$container->instance(MailTransportInterface::class, $transport);
$container->instance(MailSettings::class, $mailSettings);
$service = $container->get(PasswordResetService::class);
$templates = $container->get(EmailTemplateService::class);
$count = static fn (string $sql): int => (int) $pdo->query($sql)->fetchColumn();
$reset = static function () use ($pdo): void {
    foreach (['password_resets', 'email_logs', 'jobs', 'failed_jobs', 'audit_logs'] as $t) { $pdo->exec('DELETE FROM ' . $t); }
    $_SESSION = [];
    $GLOBALS['transport']->sent = [];
    $GLOBALS['transport']->next = null;
};
$reset();

// ---------- A. Email template UI (forgot-password) ----------
$html = $templates->render('forgot-password', [
    'recipient_name' => 'Camille <script>alert(1)</script> Reyes',
    'recipient_email' => 'camille@itams.test',
    'reset_url' => 'https://itams.example.com/reset-password?token=' . str_repeat('a', 64),
    'expires_minutes' => 60,
    'preheader' => 'Reset your ITAMS password. This link expires in 60 minutes.',
], 'https://itams.example.com', 'Reset your ITAMS password', 'Reset your ITAMS password. This link expires in 60 minutes.');
$check(str_contains($html, '<!DOCTYPE html>') && str_contains($html, 'email-card') && str_contains($html, 'max-width:600px')
    && str_contains($html, 'DM Sans') && str_contains($html, '#2563d9'), 'forgot-password email renders branded HTML layout (600px card, DM Sans, ITAMS blue)');
$check(str_contains($html, 'Reset password') && str_contains($html, 'class="email-button-cell"')
    && str_contains($html, 'href="https://itams.example.com/reset-password?token=' . str_repeat('a', 64) . '"'),
    'email contains a styled primary button linking to the reset URL');
$check(str_contains($html, 'expires in') && str_contains($html, '60 minutes') && str_contains($html, 'Didn&#039;t request this?')
    && str_contains($html, 'prefers-color-scheme: dark') && str_contains($html, 'color-scheme'),
    'email includes expiry note, security notice and dark-theme support matching ITAMS tokens');
$check(str_contains($html, 'ITAMS') && str_contains($html, 'bgcolor="#2563d9"') && !str_contains($html, '<img') && str_contains($html, 'Open ITAMS'),
    'email header/footer use a CSS-only ITAMS brand tile (no remote image to break) and app link');
$check(str_contains($html, '&lt;script&gt;alert(1)&lt;/script&gt;') && !str_contains($html, '<script>alert(1)</script>')
    && str_contains($html, 'display:none') && str_contains($html, 'Reset your ITAMS password. This link expires in 60 minutes.'),
    'dynamic values are escaped and the preheader is included for inbox previews');
$check(str_contains($html, 'If the button doesn&#039;t work') || str_contains($html, "If the button doesn't work"), 'fallback plain link is provided for clients that block buttons');

// ---------- B. Request behavior (generic, eligible accounts only) ----------
$check($service->request('nobody@itams.test', '127.0.0.1') === false && count($transport->sent) === 0 && $count('SELECT COUNT(*) FROM password_resets') === 0,
    'unknown email: no token, no email (same generic response as eligible accounts)');
$check($service->request('joshua@itams.test', '127.0.0.1') === false && count($transport->sent) === 0 && $count('SELECT COUNT(*) FROM password_resets') === 0,
    'account without a password: no reset email is sent');
$check($service->request('leaver@itams.test', '127.0.0.1') === false && count($transport->sent) === 0 && $count('SELECT COUNT(*) FROM password_resets') === 0,
    'inactive employee account: no reset email is sent');

$disabledMail = new MailSettings('brevo', false, 'sandbox', '', 'sender@itams.test', 'ITAMS', '', 5, 10, 'https://itams.example.com', 90);
$disabledService = new PasswordResetService(
    $container->get(\Itams\Contracts\UserRepositoryInterface::class), $container->get(\Itams\Repositories\PasswordResetRepository::class),
    $hasher, $transport, $disabledMail, $templates, $container->get(\Itams\Repositories\EmailLogRepository::class),
    $container->get(\Itams\Contracts\TransactionManagerInterface::class), $clock, $container->get(\Itams\Contracts\AuditLoggerInterface::class)
);
$configBlocked = false;
try { $disabledService->request('nobody@itams.test'); } catch (MailConfigurationException $e) { $configBlocked = true; }
$check($configBlocked, 'mail configuration errors are raised before account lookup (never reveals whether an email exists)');

$reset();
$sent = $service->request('adrian@itams.test', '203.0.113.9');
$check($sent === true && count($transport->sent) === 1 && $transport->sent[0]['message']->toEmail === 'adrian@itams.test'
    && $transport->sent[0]['message']->subject === 'Reset your ITAMS password', 'valid request sends one reset email to the account address');
$htmlSent = $transport->sent[0]['message']->html;
$tokenOk = preg_match('#/reset-password\?token=([a-f0-9]{64})#', $htmlSent, $m) === 1;
$token1 = $tokenOk ? $m[1] : '';
$resetRow = $pdo->query('SELECT * FROM password_resets')->fetch();
$logRow = $pdo->query('SELECT * FROM email_logs')->fetch();
$check($tokenOk && $resetRow !== false && $resetRow['token_hash'] === hash('sha256', $token1) && $resetRow['token_hash'] !== $token1
    && $resetRow['expires_at'] === '2026-12-21 11:00:00' && $resetRow['used_at'] === null && $resetRow['requested_ip'] === '203.0.113.9',
    'token is 64 hex chars, stored only as SHA-256 hash with a 60-minute expiry');
$check($logRow !== false && $logRow['email_type'] === 'password-reset' && $logRow['template'] === 'forgot-password'
    && $logRow['template_data'] === null && $logRow['status'] === 'sandbox' && $logRow['recipient_email'] === 'adrian@itams.test'
    && !str_contains(json_encode($logRow), $token1) && $count('SELECT COUNT(*) FROM jobs') === 0,
    'reset email is sent directly (not queued) and email_logs stores no template data/token, no job created');

// new request invalidates the previous link
$service->request('adrian@itams.test', '203.0.113.9');
$htmlSecond = $transport->sent[1]['message']->html;
preg_match('#/reset-password\?token=([a-f0-9]{64})#', $htmlSecond, $m2);
$token2 = $m2[1] ?? '';
$oldUsable = $count("SELECT COUNT(*) FROM password_resets WHERE used_at IS NULL AND token_hash='" . hash('sha256', $token1) . "'");
$check($token2 !== '' && $token2 !== $token1 && $oldUsable === 0, 'a new request invalidates older unused reset links');

// ---------- C. Reset validation + atomic consumption ----------
$expectError = static function (callable $fn, string $field): bool {
    try { $fn(); } catch (ValidationException $e) { return array_key_exists($field, $e->fields()) || isset($e->fields()[$field]); }
    return false;
};
$check($expectError(fn () => $service->reset($token2, 'short', 'short'), 'password'), 'new password shorter than 8 is refused');
$check($expectError(fn () => $service->reset($token2, 'new password 123', 'different'), 'password_confirmation'), 'mismatched confirmation is refused');
$check($expectError(fn () => $service->reset('not-a-token', 'new password 123', 'new password 123'), 'token'), 'malformed token is refused');
$check($expectError(fn () => $service->reset(str_repeat('b', 64), 'new password 123', 'new password 123'), 'token'), 'unknown token is refused');

$service->reset($token2, 'new password 123', 'new password 123');
$newHash = (string) $pdo->query("SELECT password_hash FROM users WHERE id='USR-1'")->fetchColumn();
$check($hasher->verify('new password 123', $newHash) && !$hasher->verify('correct horse', $newHash)
    && $count("SELECT COUNT(*) FROM audit_logs WHERE action='Password reset completed' AND module='Auth' AND record='" . mask_person_id('EMP-000001') . "'") === 1,
    'valid reset updates the password hash and writes an audit entry');
$check($expectError(fn () => $service->reset($token2, 'another password 9', 'another password 9'), 'token')
    && $hasher->verify('new password 123', (string) $pdo->query("SELECT password_hash FROM users WHERE id='USR-1'")->fetchColumn()),
    'a used token cannot be replayed and the password stays unchanged');
$check($count('SELECT COUNT(*) FROM password_resets WHERE used_at IS NOT NULL') === $count('SELECT COUNT(*) FROM password_resets'),
    'all outstanding tokens for the account are consumed after a successful reset');

// expiry
$reset();
$service->request('camille@itams.test', '127.0.0.1');
preg_match('#/reset-password\?token=([a-f0-9]{64})#', $transport->sent[0]['message']->html, $mc);
$tokenCamille = $mc[1] ?? '';
$clock->advance(61 * 60);
$check($expectError(fn () => $service->reset($tokenCamille, 'fresh password 1', 'fresh password 1'), 'token'), 'expired token (after 60 minutes) is refused');
$clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));

// failed delivery invalidates the link
$reset();
$transport->next = DeliveryResult::permanent('bad_request', 'provider rejected message');
$delivered = $service->request('adrian@itams.test', '127.0.0.1');
$failedRow = $pdo->query('SELECT * FROM password_resets')->fetch();
$failedLog = $pdo->query('SELECT * FROM email_logs')->fetch();
$check($delivered === false && $failedRow !== false && $failedRow['used_at'] !== null
    && $failedLog !== false && $failedLog['status'] === 'failed' && $failedLog['error_code'] === 'bad_request',
    'failed email delivery invalidates the token and records a failed email_log');

// rate limit
$reset();
$history = [];
for ($i = 0; $i < 3; $i++) { $history[] = $service->request('adrian@itams.test', '198.51.100.7'); }
$throttled = false;
try { $service->request('adrian@itams.test', '198.51.100.7'); } catch (ThrottledException $e) { $throttled = true; }
$check($throttled && count(array_filter($history)) === 3, 'password reset requests are rate limited (3 per 15 minutes per email/IP)');

echo PHP_EOL . ($fail === 0 ? 'ALL PASSWORD RESET CHECKS PASSED' : "$fail CHECK(S) FAILED") . PHP_EOL;
exit($fail === 0 ? 0 : 1);
