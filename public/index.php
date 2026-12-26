<?php
declare(strict_types=1);

define('BASE_PATH', dirname(__DIR__));

require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/Core/Router.php';
require BASE_PATH . '/app/Core/View.php';
require BASE_PATH . '/app/Core/Auth.php';
require BASE_PATH . '/app/Http/Middleware/PortalGuard.php';
require BASE_PATH . '/app/autoload.php';

// Session persists across browser restarts (30 days). "Sign out" still ends it server-side.
session_start([
    'cookie_lifetime' => 60 * 60 * 24 * 30,
    'cookie_httponly' => true,
    'cookie_samesite' => 'Lax',
    'cookie_secure' => !empty($_SERVER['HTTPS']),
    'cookie_path' => '/',
    'use_strict_mode' => true,
    'gc_maxlifetime' => 60 * 60 * 24 * 30,
]);

$requestPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

// REST API: everything under /api is JSON (see routes/api.php). The session is released before work starts so slow queries never block other tabs.
if ($requestPath === "/api" || str_starts_with($requestPath, "/api/")) {
    $container = container();
    $request = \Itams\Http\Request::fromGlobals();
    $kernel = $container->get(\Itams\Http\ApiKernel::class);
    session_write_close();
    $kernel->handle($request)->send();
    return;
}

// Authenticated web pages are never served from a stale browser or proxy cache.
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');

$router = new Router();
require BASE_PATH . '/routes/web.php';

$router->dispatch($_SERVER["REQUEST_METHOD"] ?? "GET", $requestPath);
