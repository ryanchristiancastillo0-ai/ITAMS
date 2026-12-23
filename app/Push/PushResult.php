<?php
declare(strict_types=1);

namespace Itams\Push;

/** Outcome of one push delivery attempt (mirrors DeliveryResult used for email). */
final class PushResult
{
    public const ACCEPTED = 'accepted';
    public const RETRYABLE = 'retryable';
    public const PERMANENT = 'permanent';
    public const UNCERTAIN = 'uncertain';

    private function __construct(
        public readonly string $outcome,
        public readonly ?int $providerStatus = null,
        public readonly string $errorCode = '',
        public readonly string $message = '',
        public readonly int $retryAfterSeconds = 0,
        public readonly bool $subscriptionExpired = false,
    ) {
    }

    public static function accepted(?int $providerStatus): self
    {
        return new self(self::ACCEPTED, $providerStatus);
    }

    public static function retryable(?int $providerStatus, string $errorCode, string $message, int $retryAfterSeconds = 0): self
    {
        return new self(self::RETRYABLE, $providerStatus, $errorCode, $message, max(0, $retryAfterSeconds));
    }

    public static function permanent(?int $providerStatus, string $errorCode, string $message, bool $subscriptionExpired = false): self
    {
        return new self(self::PERMANENT, $providerStatus, $errorCode, $message, 0, $subscriptionExpired);
    }

    public static function uncertain(?int $providerStatus, string $errorCode, string $message): self
    {
        return new self(self::UNCERTAIN, $providerStatus, $errorCode, $message);
    }

    public function isAccepted(): bool
    {
        return $this->outcome === self::ACCEPTED;
    }
}
