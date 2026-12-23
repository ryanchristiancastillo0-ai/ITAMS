<?php
declare(strict_types=1);

namespace Itams\Queue;

/** What a job handler tells the worker to do with the claimed job. */
final class JobResult
{
    public const OK = 'ok';
    public const RETRY = 'retry';
    public const FAIL = 'fail';
    public const UNCERTAIN = 'uncertain';

    private function __construct(
        public readonly string $outcome,
        public readonly string $errorCode = '',
        public readonly string $errorMessage = '',
        public readonly int $retryAfterSeconds = 0,
    ) {
    }

    public static function ok(): self
    {
        return new self(self::OK);
    }

    public static function retry(string $errorCode, string $errorMessage, int $retryAfterSeconds = 0): self
    {
        return new self(self::RETRY, $errorCode, $errorMessage, max(0, $retryAfterSeconds));
    }

    public static function fail(string $errorCode, string $errorMessage): self
    {
        return new self(self::FAIL, $errorCode, $errorMessage);
    }

    public static function uncertain(string $errorCode, string $errorMessage): self
    {
        return new self(self::UNCERTAIN, $errorCode, $errorMessage);
    }
}
