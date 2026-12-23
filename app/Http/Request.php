<?php
declare(strict_types=1);

namespace Itams\Http;

/** One incoming HTTP request. Immutable except for route parameters, which the router adds after matching. */
final class Request
{
    /**
     * @param array<string,mixed> $query
     * @param array<string,mixed> $body
     * @param array<string,string> $headers lower-case names
     * @param array<string,string> $params
     */
    public function __construct(
        public readonly string $method,
        public readonly string $path,
        public readonly array $query = [],
        public readonly array $body = [],
        public readonly array $headers = [],
        private array $params = [],
    ) {
    }

    public static function fromGlobals(): self
    {
        $headers = [];
        foreach ($_SERVER as $k => $v) {
            if (str_starts_with($k, 'HTTP_')) {
                $headers[strtolower(str_replace('_', '-', substr($k, 5)))] = (string) $v;
            }
        }
        $raw = (string) file_get_contents('php://input');
        $body = [];
        if ($raw !== '' && str_contains(strtolower($headers['content-type'] ?? ($_SERVER['CONTENT_TYPE'] ?? '')), 'json')) {
            $decoded = json_decode($raw, true);
            $body = is_array($decoded) ? $decoded : [];
        } elseif ($_POST !== []) {
            $body = $_POST;
        }
        $path = rtrim((string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH), '/') ?: '/';
        return new self(strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET'), $path, $_GET, $body, $headers);
    }

    /** @param array<string,string> $params */
    public function withParams(array $params): self
    {
        $copy = clone $this;
        $copy->params = $params;
        return $copy;
    }

    public function param(string $name): string
    {
        return $this->params[$name] ?? '';
    }

    public function input(string $key, mixed $default = null): mixed
    {
        return $this->body[$key] ?? $default;
    }

    public function header(string $name): string
    {
        return $this->headers[strtolower($name)] ?? '';
    }
}
