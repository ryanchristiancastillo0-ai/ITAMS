<?php
declare(strict_types=1);

namespace Itams\Http;

/** A finished response: status plus a JSON-able body. Emitted once, at the edge, by send(). */
final class Response
{
    /** @param array<string,mixed> $body */
    public function __construct(public readonly int $status, public readonly array $body)
    {
    }

    public function send(): void
    {
        if (headers_sent()) {
            return;
        }
        http_response_code($this->status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($this->body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    }
}
