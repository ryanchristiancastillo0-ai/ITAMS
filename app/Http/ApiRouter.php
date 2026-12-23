<?php
declare(strict_types=1);

namespace Itams\Http;

/** Collects routes. Adding an endpoint is one line in routes/api.php; this class never changes. */
final class ApiRouter
{
    /** @var list<Route> */
    private array $routes = [];
    /** @var list<class-string> */
    private array $groupMiddleware = [];

    /**
     * @param list<class-string> $middleware applied to every route registered inside $define
     */
    public function group(array $middleware, callable $define): void
    {
        $previous = $this->groupMiddleware;
        $this->groupMiddleware = [...$previous, ...$middleware];
        $define($this);
        $this->groupMiddleware = $previous;
    }

    /** @param class-string $controller */
    public function add(string $method, string $pattern, string $controller, string $action): void
    {
        $this->routes[] = new Route($method, $pattern, $controller, $action, $this->groupMiddleware);
    }

    /** @return array{0:Route,1:array<string,string>}|null  @return 'method' when the path exists with another method */
    public function find(string $method, string $path): array|string|null
    {
        $pathMatched = false;
        foreach ($this->routes as $route) {
            $params = $route->match($path);
            if ($params === null) {
                continue;
            }
            $pathMatched = true;
            if ($route->method === $method) {
                return [$route, $params];
            }
        }
        return $pathMatched ? 'method' : null;
    }
}
