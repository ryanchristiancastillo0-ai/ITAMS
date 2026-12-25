<?php
declare(strict_types=1);

namespace Itams\Services;

use DateTimeImmutable;
use DateTimeZone;
use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\MailTransportInterface;
use Itams\Contracts\PasswordHasherInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Contracts\UserRepositoryInterface;
use Itams\Exceptions\ThrottledException;
use Itams\Exceptions\ValidationException;
use Itams\Mail\DeliveryResult;
use Itams\Mail\EmailMessage;
use Itams\Mail\EmailTemplateService;
use Itams\Mail\MailSettings;
use Itams\Repositories\EmailLogRepository;
use Itams\Repositories\PasswordResetRepository;
use Throwable;

/**
 * Password reset via a single-use, hashed token.
 * The reset email is rendered and sent synchronously (not queued) so the one-time token is never stored in job payloads
 * or email_logs; only the SHA-256 hash of the token is kept in password_resets. Responses never reveal whether an
 * email address belongs to an account.
 */
final class PasswordResetService
{
    public const EXPIRES_MINUTES = 60;
    private const MAX_REQUESTS = 3;
    private const WINDOW_SECONDS = 900;

    public function __construct(
        private readonly UserRepositoryInterface $users,
        private readonly PasswordResetRepository $resets,
        private readonly PasswordHasherInterface $hasher,
        private readonly MailTransportInterface $transport,
        private readonly MailSettings $mail,
        private readonly EmailTemplateService $templates,
        private readonly EmailLogRepository $logs,
        private readonly TransactionManagerInterface $tx,
        private readonly ClockInterface $clock,
        private readonly AuditLoggerInterface $audit,
    ) {
    }

    /**
     * Requests a reset link.
     * Returns 'not_found' for unknown/ineligible accounts (caller keeps the generic response),
     * 'sent' when the provider accepted delivery, or 'failed' when the provider rejected it.
     * Configuration problems throw before any account lookup, so errors never reveal whether an email exists.
     *
     * @return 'not_found'|'sent'|'failed'
     */
    public function request(string $email, string $ip = ''): string
    {
        $this->mail->assertReadyToQueue();
        $email = mb_strtolower(trim($email));
        $this->throttle($email, $ip);

        $user = $this->users->findByEmail($email);
        if ($user === null || $user['status'] !== 'Active' || $user['employeeStatus'] !== 'active' || $user['passwordHash'] === null) {
            return 'not_found'; // unknown emails and demo accounts without a password keep the same generic response
        }

        $now = $this->nowUtc();
        $token = self::newToken();
        $tokenHash = hash('sha256', $token);
        $expiresAt = (new DateTimeImmutable($now, new DateTimeZone('UTC')))
            ->modify('+' . self::EXPIRES_MINUTES . ' minutes')->format('Y-m-d H:i:s');
        $pruneBefore = (new DateTimeImmutable($now, new DateTimeZone('UTC')))
            ->modify('-1 day')->format('Y-m-d H:i:s');

        $resetId = $this->tx->run(function () use ($user, $tokenHash, $ip, $expiresAt, $now, $pruneBefore): int {
            $this->resets->invalidateForUser($user['id'], $now);
            $id = $this->resets->create([
                'user_id' => $user['id'], 'employee_id' => $user['employeeId'], 'token_hash' => $tokenHash,
                'requested_email' => $user['email'], 'requested_ip' => $ip !== '' ? mb_substr($ip, 0, 45) : null,
                'expires_at' => $expiresAt, 'created_at' => $now,
            ]);
            $this->resets->deleteOlderThan($pruneBefore);
            return $id;
        });

        $baseUrl = rtrim($this->mail->appUrl, '/');
        $resetUrl = $baseUrl . '/reset-password?token=' . $token;
        $subject = 'Reset your ITAMS password';
        $html = $this->templates->render('forgot-password', [
            'recipient_name' => $user['name'],
            'recipient_email' => $user['email'],
            'reset_url' => $resetUrl,
            'expires_minutes' => self::EXPIRES_MINUTES,
            'preheader' => 'Reset your ITAMS password. This link expires in ' . self::EXPIRES_MINUTES . ' minutes.',
        ], $baseUrl, $subject);

        $result = DeliveryResult::uncertain('send_exception', 'The email could not be prepared.');
        try {
            $result = $this->transport->send(new EmailMessage($user['email'], $user['name'], $subject, $html), $this->mail->mode);
        } catch (Throwable) {
            $result = DeliveryResult::uncertain('send_exception', 'The email provider call failed.');
        }

        $accepted = $result->isAccepted();
        $status = $accepted ? ($this->mail->mode === 'sandbox' ? 'sandbox' : 'accepted') : 'failed';
        if (!$accepted) {
            $this->resets->markUsed($resetId, $now); // a link that was never delivered cannot be used
        }
        try {
            $this->logs->recordDirect([
                'employee_id' => $user['employeeId'], 'recipient_email' => $user['email'], 'recipient_name' => $user['name'],
                'email_type' => 'password-reset', 'template' => 'forgot-password', 'subject' => $subject,
                'delivery_mode' => $this->mail->mode, 'status' => $status,
                'provider_message_id' => $result->providerMessageId, 'error_code' => $accepted ? null : ($result->errorCode ?: 'send_failed'),
                'error_message' => $accepted ? null : $result->message,
                'idempotency_key' => 'password-reset:' . $resetId, 'now' => $now,
            ]);
        } catch (Throwable) {
            // Logging must never leak the token or turn a delivered reset into an error.
        }
        return $accepted ? 'sent' : 'failed';
    }

    /** Validates the token + new password and consumes the token atomically with the password update. */
    public function reset(string $token, string $new, string $confirm): void
    {
        $token = trim($token);
        $errors = [];
        if ($token === '' || preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
            $errors['token'] = 'This password reset link is invalid or has expired. Please request a new one.';
        }
        if (mb_strlen($new) < PasswordService::MIN_LENGTH) {
            $errors['password'] = 'Use at least ' . PasswordService::MIN_LENGTH . ' characters.';
        }
        if ($confirm !== $new) {
            $errors['password_confirmation'] = 'The two passwords don\'t match.';
        }
        if ($errors !== []) {
            throw new ValidationException($errors, (string) reset($errors));
        }

        $now = $this->nowUtc();
        $row = $this->resets->findValidByHash(hash('sha256', $token), $now);
        if ($row === null) {
            throw new ValidationException(['token' => 'This password reset link is invalid or has expired. Please request a new one.']);
        }
        $user = $this->users->findByEmail((string) $row['requested_email']);
        if ($user === null || $user['id'] !== $row['user_id'] || $user['status'] !== 'Active' || $user['employeeStatus'] !== 'active' || $user['passwordHash'] === null) {
            throw new ValidationException(['token' => 'This password reset link is invalid or has expired. Please request a new one.']);
        }
        $newHash = $this->hasher->hash($new);
        $resetId = (int) $row['id'];
        $userId = (string) $row['user_id'];
        $employeeId = (string) $row['employee_id'];

        $this->tx->run(function () use ($resetId, $userId, $employeeId, $newHash, $now): void {
            if (!$this->resets->markUsed($resetId, $now)) {
                throw new ValidationException(['token' => 'This password reset link has already been used. Please request a new one.']);
            }
            $this->resets->invalidateForUser($userId, $now);
            $this->users->updatePasswordHash($employeeId, $newHash);
            $this->audit->record('Password reset completed', 'Auth', mask_person_id($employeeId), null, null, 'Password reset link');
        });
    }

    /**
     * Sends a 6-digit password reset code to the signed-in user's email (no email input needed).
     * @return array{sent:bool,email:string}
     */
    public function requestCodeForUser(string $employeeId, string $ip = ''): array
    {
        $this->mail->assertReadyToQueue();
        $user = $this->users->findByEmployeeId($employeeId);
        if ($user === null || $user['status'] !== 'Active' || $user['employeeStatus'] !== 'active' || $user['passwordHash'] === null) {
            throw new ValidationException(['email' => 'Password reset is not available for this account.'], 'Password reset is not available for this account.');
        }
        $this->throttle($user['email'], $ip);

        $now = $this->nowUtc();
        $code = self::newCode();
        $tokenHash = hash('sha256', $code);
        $expiresAt = (new DateTimeImmutable($now, new DateTimeZone('UTC')))
            ->modify('+10 minutes')->format('Y-m-d H:i:s');
        $pruneBefore = (new DateTimeImmutable($now, new DateTimeZone('UTC')))
            ->modify('-1 day')->format('Y-m-d H:i:s');

        $resetId = $this->tx->run(function () use ($user, $tokenHash, $ip, $expiresAt, $now, $pruneBefore): int {
            $this->resets->invalidateForUser($user['id'], $now);
            $id = $this->resets->create([
                'user_id' => $user['id'], 'employee_id' => $user['employeeId'], 'token_hash' => $tokenHash,
                'requested_email' => $user['email'], 'requested_ip' => $ip !== '' ? mb_substr($ip, 0, 45) : null,
                'expires_at' => $expiresAt, 'created_at' => $now,
            ]);
            $this->resets->deleteOlderThan($pruneBefore);
            return $id;
        });

        $baseUrl = rtrim($this->mail->appUrl, '/');
        $subject = 'Your ITAMS password reset code';
        $html = $this->templates->render('password-reset-code', [
            'recipient_name' => $user['name'],
            'recipient_email' => $user['email'],
            'code' => $code,
            'expires_minutes' => 10,
            'preheader' => 'Your ITAMS password reset code is ' . $code . '. It expires in 10 minutes.',
        ], $baseUrl, $subject);

        $result = DeliveryResult::uncertain('send_exception', 'The email could not be prepared.');
        try {
            $result = $this->transport->send(new EmailMessage($user['email'], $user['name'], $subject, $html), $this->mail->mode);
        } catch (Throwable) {
            $result = DeliveryResult::uncertain('send_exception', 'The email provider call failed.');
        }

        $accepted = $result->isAccepted();
        $status = $accepted ? ($this->mail->mode === 'sandbox' ? 'sandbox' : 'accepted') : 'failed';
        if (!$accepted) {
            $this->resets->markUsed($resetId, $now);
        }
        try {
            $this->logs->recordDirect([
                'employee_id' => $user['employeeId'], 'recipient_email' => $user['email'], 'recipient_name' => $user['name'],
                'email_type' => 'password-reset-code', 'template' => 'password-reset-code', 'subject' => $subject,
                'delivery_mode' => $this->mail->mode, 'status' => $status,
                'provider_message_id' => $result->providerMessageId, 'error_code' => $accepted ? null : ($result->errorCode ?: 'send_failed'),
                'error_message' => $accepted ? null : $result->message,
                'idempotency_key' => 'password-reset-code:' . $resetId, 'now' => $now,
            ]);
        } catch (Throwable) {
            // Logging must never leak the code or turn a delivered reset into an error.
        }
        if (!$accepted) {
            throw new ValidationException(['code' => 'We could not send the reset code right now. Please try again later.'], 'We could not send the reset code right now. Please try again later.');
        }
        return ['sent' => true, 'email' => self::maskEmail((string) $user['email'])];
    }

    /** Verifies a 6-digit code for the signed-in user and sets a new password. */
    public function resetWithCode(string $employeeId, string $code, string $new, string $confirm): void
    {
        $code = preg_replace('/\s+/', '', trim($code)) ?? '';
        $errors = [];
        if (preg_match('/^[0-9]{6}$/', $code) !== 1) {
            $errors['code'] = 'Enter the 6-digit code from your email.';
        }
        if (mb_strlen($new) < PasswordService::MIN_LENGTH) {
            $errors['password'] = 'Use at least ' . PasswordService::MIN_LENGTH . ' characters.';
        }
        if ($confirm !== $new) {
            $errors['password_confirmation'] = 'The two passwords don\'t match.';
        }
        if ($errors !== []) {
            throw new ValidationException($errors, (string) reset($errors));
        }

        $user = $this->users->findByEmployeeId($employeeId);
        if ($user === null || $user['status'] !== 'Active' || $user['employeeStatus'] !== 'active' || $user['passwordHash'] === null) {
            throw new ValidationException(['code' => 'Password reset is not available for this account.'], 'Password reset is not available for this account.');
        }

        $now = $this->nowUtc();
        $row = $this->resets->findValidByHash(hash('sha256', $code), $now);
        if ($row === null || (string) $row['employee_id'] !== $employeeId || (string) $row['user_id'] !== (string) $user['id']) {
            throw new ValidationException(['code' => 'This code is invalid or has expired. Please request a new one.']);
        }

        $newHash = $this->hasher->hash($new);
        $resetId = (int) $row['id'];
        $userId = (string) $row['user_id'];

        $this->tx->run(function () use ($resetId, $userId, $employeeId, $newHash, $now): void {
            if (!$this->resets->markUsed($resetId, $now)) {
                throw new ValidationException(['code' => 'This code has already been used. Please request a new one.']);
            }
            $this->resets->invalidateForUser($userId, $now);
            $this->users->updatePasswordHash($employeeId, $newHash);
            $this->audit->record('Password reset completed', 'Auth', mask_person_id($employeeId), null, null, 'Password reset code');
        });
    }

    private static function maskEmail(string $email): string
    {
        $parts = explode('@', $email, 2);
        $local = $parts[0] ?? '';
        $domain = $parts[1] ?? '';
        $head = mb_substr($local, 0, 1);
        return ($head !== '' ? $head . str_repeat('*', max(3, min(6, mb_strlen($local) - 1))) : '***') . ($domain !== '' ? '@' . $domain : '');
    }

    private static function newCode(): string
    {
        return str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    }

    private static function newToken(): string
    {
        // 64 hex characters derived from 32 random bytes; only its SHA-256 hash is stored.
        return hash('sha256', random_bytes(32));
    }

    private function throttle(string $email, string $ip): void
    {
        if (session_status() !== PHP_SESSION_ACTIVE && PHP_SAPI !== 'cli') {
            return;
        }
        $now = time();
        $bucket = is_array($_SESSION['password_reset_throttle'] ?? null) ? $_SESSION['password_reset_throttle'] : [];
        $key = hash('sha256', $email . '|' . $ip);
        $recent = array_values(array_filter((array) ($bucket[$key] ?? []), static fn ($t): bool => is_int($t) && $t > $now - self::WINDOW_SECONDS));
        if (count($recent) >= self::MAX_REQUESTS) {
            throw new ThrottledException('Too many password reset requests. Please wait a few minutes and try again.');
        }
        $recent[] = $now;
        $bucket[$key] = $recent;
        $_SESSION['password_reset_throttle'] = $bucket;
    }

    private function nowUtc(): string
    {
        return $this->clock->now()->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }
}
