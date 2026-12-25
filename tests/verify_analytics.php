<?php
declare(strict_types=1);
define('BASE_PATH', dirname(__DIR__));
require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/autoload.php';

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) { $fail++; }
};

$pages = require BASE_PATH . '/config/pages.php';
$nav = require BASE_PATH . '/config/navigation.php';
$routes = file_get_contents(BASE_PATH . '/routes/api.php');
$web = file_get_contents(BASE_PATH . '/routes/web.php');

$shared = array_column($pages['shared'], 0);
$check(in_array('/analytics', $shared, true), 'analytics page registered in config/pages.php');
$check(($pages['views']['shared/analytics/asset-reports'] ?? null) === 'pages/shared/analytics/index', 'analytics view mapping exists');
$hasNav = false;
foreach ($nav['main'] as $item) { if (($item['href'] ?? '') === '/analytics') { $hasNav = true; } }
$check($hasNav, 'analytics navigation item exists');
$check(str_contains($routes, "AnalyticsController::class, 'overview'"), 'analytics API routes registered');
$check(is_file(BASE_PATH . '/app/Views/pages/shared/analytics/index.php'), 'analytics view exists');
$check(is_file(BASE_PATH . '/public/assets/js/pages/shared/analytics/asset-reports.js'), 'analytics JS page exists');
$check(is_file(BASE_PATH . '/public/assets/js/services/analyticsService.js'), 'analytics JS service exists');
$check(class_exists(\Itams\Services\Analytics\AnalyticsService::class), 'AnalyticsService class loads');
$check(class_exists(\Itams\Repositories\AnalyticsRepository::class), 'AnalyticsRepository class loads');
$check(class_exists(\Itams\Http\Controllers\AnalyticsController::class), 'AnalyticsController class loads');

$svc = new ReflectionClass(\Itams\Services\Analytics\AnalyticsService::class);
foreach (['overview','inventory','demand','maintenance','reorderRows','insights','options'] as $m) {
    $check($svc->hasMethod($m), "AnalyticsService::$m exists");
}

echo PHP_EOL . ($fail === 0 ? 'PASS' : "FAIL ($fail)") . PHP_EOL;
exit($fail === 0 ? 0 : 1);
