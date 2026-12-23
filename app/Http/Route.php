<?php
declare(strict_types=1);

namespace Itams\Http;

/** One API route: method + path pattern -> controller method, plus the middleware it needs. */
final class Route
{
    /**
     * @param class-string $controller
     * @param list<class-string> $middleware
     */
    public function __construct(
        public readonly string $method,
        public readonly string $pattern,
        public readonly string $controller,
        public readonly string $action,
        public readonly array $middleware = [],
    ) {
    }

    /** @return array<string,string>|null route params, or null when the path does not match */
    public function match(string $path): ?array
    {
        $regex = preg_replace('/\{([a-zA-Z_]+)\}/', '(?P<$1>[A-Za-z0-9_.\-]+)', $this->pattern);
        return preg_match('#^' . $regex . '$#', $path, $m)
            ? array_filter($m, static fn ($k): bool => is_string($k), ARRAY_FILTER_USE_KEY)
            : null;
    }
}
