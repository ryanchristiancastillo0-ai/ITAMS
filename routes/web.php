<?php
/** @var Router $router */

use Itams\Http\Controllers\AuthController;
use Itams\Http\Controllers\PageController;

// ---- Public: one login for every role -------------------------------------------------------------
$router->get('/', PageController::class, 'home');
$router->get('/login', AuthController::class, 'login');
$router->post('/login', AuthController::class, 'loginSubmit');
$router->post('/logout', AuthController::class, 'logout');
$router->get('/forgot-password', AuthController::class, 'forgot');
$router->post('/forgot-password', AuthController::class, 'forgotSubmit');
$router->get('/reset-password', AuthController::class, 'reset');
$router->post('/reset-password', AuthController::class, 'resetSubmit');
$router->get('/app-version', PageController::class, 'appVersion');

// ---- Portals ---------------------------------------------------------------------------------------
// Every page is a client-rendered module (public/assets/js/pages/<module>.js). The same module is served under each
// portal that may use it; the portal guard checks sign-in, portal and capability (see PortalGuard).
$pages = require BASE_PATH . '/config/pages.php';
$roles = Auth::roles();

$views = $pages['views'] ?? [];

$app = static function (string $path, string $role, string $module, string $heading, string $trail, string $cap) use ($router, $roles, $views): void {
    $router->get('/' . $roles[$role]['prefix'] . $path, PageController::class, 'app', [
        'page' => $module, 'view' => $views[$module] ?? null, 'heading' => $heading, 'trail' => $trail, 'cap' => $cap, 'portal' => $role,
    ]);
};

foreach ($pages['dashboards'] as $role => [$module, $cap]) {
    $app('/dashboard', $role, $module, 'Dashboard', '', $cap);
}
foreach ($pages['shared'] as [$path, $module, $heading, $trail, $cap, $portals]) {
    foreach ($portals as $role) {
        $app($path, $role, $module, $heading, $trail, $cap);
    }
    // Pre-portal URL (bookmarks, old links): redirect into the visitor's own portal.
    $router->get($path, PageController::class, 'legacy', ['rel' => $path, 'cap' => $cap]);
}
foreach ($pages['account'] as [$path, $module, $heading, $trail, $cap]) {
    foreach (array_keys($roles) as $role) {
        $app($path, $role, $module, $heading, $trail, $cap);
    }
    $router->get($path, PageController::class, 'legacy', ['rel' => $path]);
}
foreach ($pages['employee'] as [$path, $module, $heading, $trail, $cap]) {
    $router->get($path, PageController::class, 'app', [
        'page' => $module, 'view' => $views[$module] ?? null, 'heading' => $heading, 'trail' => $trail, 'cap' => $cap, 'portal' => 'employee',
    ]);
}

// Old URLs that do not map one-to-one.
$router->get('/dashboard', PageController::class, 'legacy', ['rel' => '/dashboard']);
$router->get('/system/settings', PageController::class, 'legacy', ['rel' => '/settings']);
foreach (['/my/assets' => '/employee/my-assets', '/my/requests' => '/employee/my-requests', '/my/returns' => '/employee/return-requests',
          '/my/issues' => '/employee/report-issue', '/my/clearance' => '/employee/my-clearance'] as $old => $new) {
    $router->get($old, PageController::class, 'legacy', ['to' => $new]);
}
