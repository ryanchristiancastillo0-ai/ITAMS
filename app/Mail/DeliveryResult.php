<?php
declare(strict_types=1);

namespace Itams\Mail;

/**
 * Outcome of one provider send attempt. The classification drives retry behaviour:
 *  - ACCEPTED: the provider accepted the message (HTTP 201). Not proof of delivery to the inbox.
 *  - RETRYABLE: safe to retry later (no acceptance was possible, or the provider said try again).
 *  - PERMANENT: retrying cannot succeed (bad request, credentials, configuration, sender).
 *  - UNCERTAIN: the request may have been accepted but no reliable response arrived. Never auto-resent.
 */
final class DeliveryResult
{
    public const ACCEPTED = 'accepted';
    public const RETRYABLE = 'retryable';
    public const PERMANENT = 'permanent';
    public const UNCERTAIN = 'uncertain';

    private function __construct(
        public readonly string $outcome,
        public readonly ?string $providerMessageId = null,
        public readonly string $errorCode = '',
        public readonly string $message = '',
        public readonly int $retryAfterSeconds = 0,
    ) {
    }

    public static function accepted(?string $providerMessageId): self
    {
        return new self(self::ACCEPTED, $providerMessageId, '', '');
    }

    public static function retryable(string $errorCode, string $message, int $retryAfterSeconds = 0): self
    {
        return new self(self::RETRYABLE, null, $errorCode, $message, max(0, $retryAfterSeconds));
    }

    public static function permanent(string $errorCode, string $message): self
    {
        return new self(self::PERMANENT, null, $errorCode, $message);
    }

    public static function uncertain(string $errorCode, string $message): self
    {
        return new self(self::UNCERTAIN, null, $errorCode, $message);
    }

    public function isAccepted(): bool
    {
        return $this->outcome === self::ACCEPTED;
    }
}
