<?php
declare(strict_types=1);

namespace Itams\Http;

use Itams\Core\Container;
use Itams\Http\Middleware\MiddlewareInterface;
use Throwable;

/** Front controller for /api: find the route, run its middleware, call the controller, always answer with JSON. */
final class ApiKernel
{
    public function __construct(
        private readonly Container $container,
        private readonly ApiRouter $router,
        private readonly JsonResponder $json,
    ) {
    }

    public function handle(Request $request): Response
    {
        try {
            $found = $this->router->find($request->method, $request->path);
            if ($found === null) {
                return new Response(404, ['error' => 'Endpoint not found.', 'fields' => (object) []]);
            }
            if ($found === 'method') {
                return new Response(405, ['error' => 'Method not allowed.', 'fields' => (object) []]);
            }
            [$route, $params] = $found;
            $request = $request->withParams($params);

            $core = function (Request $r) use ($route): Response {
                $controller = $this->container->get($route->controller);
                $result = $controller->{$route->action}($r);
                return $result instanceof Response ? $result : $this->json->ok((array) $result);
            };
            $pipeline = array_reduce(
                array_reverse($route->middleware),
                function (callable $next, string $class): callable {
                    /** @var MiddlewareInterface $mw */
                    $mw = $this->container->get($class);
                    return static fn (Request $r): Response => $mw->handle($r, $next);
                },
                $core,
            );
            return $pipeline($request);
        } catch (Throwable $e) {
            return $this->json->fail($e);
        }
    }
}
