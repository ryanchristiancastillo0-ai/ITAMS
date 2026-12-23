<?php
declare(strict_types=1);

/** Minimal GET router. Static paths plus `{name}` segments (captured into $params['args']). */
final class Router
{
    /** @var array<string, array{0: string, 1: string, 2: array<string,mixed>}> */
    private array $routes = [];
    /** @var array<string, array{0: string, 1: string, 2: array<string,mixed>}> */
    private array $postRoutes = [];
    /** @var list<array{0: string, 1: string, 2: string, 3: array<string,mixed>}> regex, controller, method, params */
    private array $patterns = [];

    /** @param array<string,mixed> $params */
    public function get(string $path, string $controller, string $method, array $params = []): void
    {
        $path = rtrim($path, '/') ?: '/';
        if (str_contains($path, '{')) {
            $regex = preg_replace('/\{([a-z_]+)\}/', '(?P<$1>[A-Za-z0-9_.-]+)', $path);
            $this->patterns[] = ['#^' . $regex . '$#', $controller, $method, $params];
            return;
        }
        $this->routes[$path] = [$controller, $method, $params];
    }

    public function post(string $path, string $controller, string $method): void
    {
        $this->postRoutes[rtrim($path, '/') ?: '/'] = [$controller, $method, []];
    }

    public function dispatch(string $httpMethod, string $path): void
    {
        $path = rtrim($path, '/') ?: '/';
        $found = null;

        if ($httpMethod === 'GET') {
            if (isset($this->routes[$path])) {
                $found = $this->routes[$path] + [3 => []];
            } else {
                foreach ($this->patterns as [$regex, $controller, $method, $params]) {
                    if (preg_match($regex, $path, $m)) {
                        $params['args'] = array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY);
                        $found = [$controller, $method, $params];
                        break;
                    }
                }
            }
        }

        if ($httpMethod === 'POST' && isset($this->postRoutes[$path])) {
            $found = $this->postRoutes[$path];
        }

        if ($found === null) {
            http_response_code(404);
            View::render('pages/errors/404', ['title' => 'Page not found', 'home' => Auth::check() ? Auth::home() : '/login'], Auth::check() ? 'layouts/app' : 'layouts/auth');
            return;
        }

        [$controller, $method, $params] = $found;
        (new $controller())->$method($path, $params);
    }
}
