<?php
declare(strict_types=1);

namespace Itams\Push;

use Itams\Database\Env;
use Itams\Exceptions\Push\PushConfigurationException;

/** Web Push configuration parsed once from .env. Only the public key is ever sent to the browser. */
final class PushSettings
{
    public function __construct(
        public readonly bool $enabled,
        public readonly string $subject,
        public readonly string $publicKey,
        public readonly string $privateKey,
        public readonly int $ttlSeconds,
        public readonly int $maxAttempts,
        public readonly int $timeoutSeconds,
        public readonly string $icon,
    ) {
    }

    public static function fromEnv(Env $env): self
    {
        $defaults = require BASE_PATH . '/config/push.php';
        $str = static fn (string $key, mixed $fallback): string => (string) $env->get($key, (string) $fallback);

        return new self(
            enabled: filter_var($env->get('WEB_PUSH_ENABLED', $defaults['enabled'] ? 'true' : 'false'), FILTER_VALIDATE_BOOLEAN),
            subject: trim($str('VAPID_SUBJECT', $defaults['subject'])),
            publicKey: trim($str('VAPID_PUBLIC_KEY', $defaults['public_key'])),
            privateKey: trim($str('VAPID_PRIVATE_KEY', $defaults['private_key'])),
            ttlSeconds: self::intValue($env->get('WEB_PUSH_TTL', (string) $defaults['ttl']), 0, 2419200, (int) $defaults['ttl']),
            maxAttempts: self::intValue($env->get('WEB_PUSH_MAX_ATTEMPTS', (string) $defaults['max_attempts']), 1, 10, (int) $defaults['max_attempts']),
            timeoutSeconds: self::intValue($env->get('WEB_PUSH_TIMEOUT', (string) $defaults['timeout']), 1, 120, (int) $defaults['timeout']),
            icon: $defaults['icon'],
        );
    }

    /** True when the feature flag is on. */
    public function isEnabled(): bool
    {
        return $this->enabled;
    }

    /** True when enabled AND the VAPID triple looks usable. Queueing/dispatch requires this. */
    public function isConfigured(): bool
    {
        return $this->enabled && $this->assertReadyQuietly();
    }

    public function assertReady(): void
    {
        if (!$this->enabled) {
            throw new PushConfigurationException('Web Push is disabled (WEB_PUSH_ENABLED=false).');
        }
        if (!self::validSubject($this->subject)) {
            throw new PushConfigurationException('VAPID_SUBJECT must be a mailto: address or an https URL.');
        }
        if ($this->publicKey === '' || $this->privateKey === '') {
            throw new PushConfigurationException('VAPID keys are not configured. Run php bin/generate-vapid-keys.php.');
        }
        if (!WebPushCrypto::isValidVapidPublicKey($this->publicKey) || !WebPushCrypto::isValidVapidPrivateKey($this->privateKey)) {
            throw new PushConfigurationException('VAPID keys are not valid base64url P-256 keys.');
        }
    }

    private function assertReadyQuietly(): bool
    {
        try {
            $this->assertReady();
            return true;
        } catch (PushConfigurationException) {
            return false;
        }
    }

    private static function validSubject(string $subject): bool
    {
        if (str_starts_with($subject, 'mailto:')) {
            return filter_var(substr($subject, 7), FILTER_VALIDATE_EMAIL) !== false;
        }
        if (str_starts_with($subject, 'https://')) {
            return filter_var($subject, FILTER_VALIDATE_URL) !== false;
        }
        return false;
    }

    private static function intValue(?string $raw, int $min, int $max, int $fallback): int
    {
        if ($raw === null || !preg_match('/^\d+$/', trim($raw))) {
            return $fallback;
        }
        return max($min, min($max, (int) trim($raw)));
    }
}
