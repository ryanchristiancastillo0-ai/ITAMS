<?php
declare(strict_types=1);

namespace Itams\Http;

use Closure;
use Throwable;

/**
 * A finished response: status plus a JSON-able body, or a streamed file download.
 * Emitted once, at the edge, by send(). Controllers never call header() or echo.
 */
final class Response
{
    /**
     * @param array<string,mixed> $body
     * @param null|Closure():void $streamer writes the response body when present
     * @param array<string,string> $headers extra download headers
     * @param null|Closure():void $cleanup always runs after streaming (even on failure)
     */
    public function __construct(
        public readonly int $status,
        public readonly array $body = [],
        private readonly ?Closure $streamer = null,
        private readonly array $headers = [],
        private readonly ?Closure $cleanup = null,
    ) {
    }

    /**
     * An authenticated attachment download. The filename is reduced to a safe ASCII token so
     * it can never break the Content-Disposition header; the writer streams the body.
     */
    public static function download(
        string $filename,
        string $contentType,
        Closure $streamer,
        ?int $size = null,
        ?Closure $cleanup = null,
    ): self {
        $safe = preg_replace('/[^A-Za-z0-9._-]/', '-', basename($filename)) ?: 'download';
        $headers = [
            'Content-Type' => $contentType,
            'Content-Disposition' => 'attachment; filename="' . $safe . '"',
            'Cache-Control' => 'no-store, private, max-age=0',
            'Pragma' => 'no-cache',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Transfer-Encoding' => 'binary',
        ];
        if ($size !== null && $size >= 0) {
            $headers['Content-Length'] = (string) $size;
        }
        return new self(200, [], $streamer, $headers, $cleanup);
    }

    public function send(): void
    {
        if (headers_sent()) {
            if ($this->cleanup !== null) {
                ($this->cleanup)();
            }
            return;
        }
        http_response_code($this->status);

        if ($this->streamer !== null) {
            foreach ($this->headers as $name => $value) {
                header($name . ': ' . $value);
            }
            try {
                ($this->streamer)();
            } catch (Throwable $e) {
                // Headers are already sent; log and stop cleanly instead of leaking a stack trace into the file.
                error_log('Download stream failed: ' . $e->getMessage());
            } finally {
                if ($this->cleanup !== null) {
                    ($this->cleanup)();
                }
            }
            return;
        }

        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($this->body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    }
}
