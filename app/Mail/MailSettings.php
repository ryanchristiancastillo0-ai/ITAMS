<?php
declare(strict_types=1);

namespace Itams\Mail;

use Itams\Database\Env;
use Itams\Exceptions\Mail\MailConfigurationException;

/** Email configuration parsed once from .env. Secrets are never echoed in messages or logs. */
final class MailSettings
{
    public const MODES = ['sandbox', 'development', 'production'];

    public function __construct(
        public readonly string $driver,
        public readonly bool $enabled,
        public readonly string $mode,
        public readonly string $apiKey,
        public readonly string $fromAddress,
        public readonly string $fromName,
        public readonly string $testRecipient,
        public readonly int $connectTimeout,
        public readonly int $requestTimeout,
        public readonly string $appUrl,
        public readonly int $logRetentionDays,
    ) {
    }

    public static function fromEnv(Env $env): self
    {
        $defaults = require BASE_PATH . '/config/mail.php';
        $str = static fn (string $key, mixed $fallback): string => (string) $env->get($key, (string) $fallback);

        return new self(
            driver: strtolower(trim($str('MAIL_DRIVER', $defaults['driver']))),
            enabled: filter_var($env->get('MAIL_ENABLED', $defaults['enabled'] ? 'true' : 'false'), FILTER_VALIDATE_BOOLEAN),
            mode: strtolower(trim($str('MAIL_MODE', $defaults['mode']))),
            apiKey: trim((string) $env->get('BREVO_API_KEY', (string) $defaults['api_key'])),
            fromAddress: trim($str('MAIL_FROM_ADDRESS', $defaults['from_address'])),
            fromName: trim($str('MAIL_FROM_NAME', $defaults['from_name'])),
            testRecipient: trim($str('MAIL_TEST_RECIPIENT', $defaults['test_recipient'])),
            connectTimeout: self::intValue($env->get('MAIL_CONNECT_TIMEOUT', (string) $defaults['connect_timeout']), 1, 60, (int) $defaults['connect_timeout']),
            requestTimeout: self::intValue($env->get('MAIL_REQUEST_TIMEOUT', (string) $defaults['request_timeout']), 1, 120, (int) $defaults['request_timeout']),
            appUrl: rtrim(trim($str('APP_URL', $defaults['app_url'])), '/'),
            logRetentionDays: self::intValue($env->get('MAIL_LOG_RETENTION_DAYS', (string) $defaults['log_retention_days']), 1, 3650, (int) $defaults['log_retention_days']),
        );
    }

    /** Checked before an email may be queued. Throws a safe message (no secrets). */
    public function assertReadyToQueue(): void
    {
        if (!$this->enabled) {
            throw new MailConfigurationException('Email delivery is disabled (MAIL_ENABLED=false).');
        }
        $this->assertSharedConfiguration();
        $this->assertModeConfiguration($this->mode);
    }

    /** Checked before a provider call. The mode must be one of the supported values and match the job's stored mode. */
    public function assertReadyToSend(string $deliveryMode): void
    {
        $this->assertSharedConfiguration();
        if (!in_array($deliveryMode, self::MODES, true)) {
            throw new MailConfigurationException('MAIL_MODE must be sandbox, development or production.');
        }
        if ($deliveryMode !== $this->mode) {
            throw new MailConfigurationException('Delivery mode changed after this email was queued; it was not sent.');
        }
        $this->assertModeConfiguration($deliveryMode);
    }

    private function assertSharedConfiguration(): void
    {
        if ($this->driver !== 'brevo') {
            throw new MailConfigurationException('MAIL_DRIVER must be brevo.');
        }
        if (!in_array($this->mode, self::MODES, true)) {
            throw new MailConfigurationException('MAIL_MODE must be sandbox, development or production.');
        }
        if ($this->apiKey === '') {
            throw new MailConfigurationException('BREVO_API_KEY is not configured.');
        }
        if (!filter_var($this->fromAddress, FILTER_VALIDATE_EMAIL)) {
            throw new MailConfigurationException('MAIL_FROM_ADDRESS must be a valid sender email address.');
        }
        if ($this->fromName === '') {
            throw new MailConfigurationException('MAIL_FROM_NAME is required.');
        }
    }

    private function assertModeConfiguration(string $mode): void
    {
        if ($mode === 'development' && !filter_var($this->testRecipient, FILTER_VALIDATE_EMAIL)) {
            throw new MailConfigurationException('Development mode requires MAIL_TEST_RECIPIENT to be a valid email address.');
        }
        if ($mode === 'production') {
            $parts = parse_url($this->appUrl);
            $host = is_array($parts) ? strtolower((string) ($parts['host'] ?? '')) : '';
            $scheme = is_array($parts) ? strtolower((string) ($parts['scheme'] ?? '')) : '';
            if ($scheme !== 'https' || $host === '' || in_array($host, ['localhost', '127.0.0.1', '::1'], true)) {
                throw new MailConfigurationException('Production mode requires APP_URL to be a public https address.');
            }
        }
    }

    private static function intValue(?string $raw, int $min, int $max, int $fallback): int
    {
        if ($raw === null || !preg_match('/^\d+$/', trim($raw))) {
            return $fallback;
        }
        return max($min, min($max, (int) trim($raw)));
    }
}
