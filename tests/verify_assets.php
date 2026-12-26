<?php
declare(strict_types=1);

/**
 * php tests/verify_assets.php
 * Offline static checks for automatic asset versioning, the PHP-generated ES module import map,
 * startup recovery, service worker versioned caching, and deployment update detection.
 */
define('BASE_PATH', dirname(__DIR__));
require BASE_PATH . '/app/Core/helpers.php';

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) {
        $fail++;
    }
};
$read = static fn (string $rel): string => (string) @file_get_contents(BASE_PATH . '/' . ltrim($rel, '/'));
$exists = static fn (string $rel): bool => is_file(BASE_PATH . '/' . ltrim($rel, '/'));

// ---------- A. Asset helper ----------
$mainMtime = (string) filemtime(BASE_PATH . '/public/assets/js/main.js');
$mainUrl = asset('js/main.js');
$check($mainUrl === '/assets/js/main.js?v=' . $mainMtime, 'asset() versions main.js with its filemtime');
$check($mainUrl === asset('js/main.js'), 'asset() version is stable while the file is unchanged');
$check(preg_match('#^/assets/js/main\.js\?foo=1&bar=2&v=\d+#', asset('js/main.js?foo=1&bar=2')) === 1,
    'asset() preserves existing query parameters');
$check(asset('js/main.js?foo=1&v=999#section') === '/assets/js/main.js?foo=1&v=' . $mainMtime . '#section',
    'asset() replaces a manual v and preserves other query parameters and fragments');
$cssUrl = asset('css/components.css');
$check(preg_match('#^/assets/css/components\.css\?v=\d+$#', $cssUrl) === 1, 'asset() versions CSS files');
$check(asset('fonts/dm-sans/DMSans-latin.woff2') === '/assets/fonts/dm-sans/DMSans-latin.woff2',
    'asset() leaves fonts unversioned so preload and CSS font URLs stay identical');
$imageUrl = image_url('auth/login-visual.jpeg');
$check($imageUrl !== null && preg_match('#^/assets/images/auth/login-visual\.jpeg\?v=\d+$#', $imageUrl) === 1,
    'image_url() uses one automatic version query parameter');
$helpers = $read('app/Core/helpers.php');
$assetFn = substr($helpers, strpos($helpers, 'function asset(') ?: 0, 1400);
$check(!str_contains($assetFn, 'time()') && !str_contains($assetFn, 'Date.now') && !str_contains($assetFn, 'rand(') && !str_contains($assetFn, 'random_'),
    'asset() never uses time(), Date.now() or random values');
$check(str_contains($helpers, 'function asset_version(') && str_contains($helpers, 'function asset_import_map(')
    && str_contains($helpers, 'function asset_import_map_tag(') && str_contains($helpers, 'function asset_build_version('),
    'central asset version, import map and build fingerprint helpers exist');

// ---------- B. Import map coverage and nested module resolution ----------
$map = asset_import_map();
$check(count($map) >= 150, 'import map includes every local ES module (' . count($map) . ' entries)');
$mapOk = true;
foreach ($map as $canonical => $versioned) {
    if (!str_starts_with($canonical, '/assets/js/') || !str_contains($versioned, '?v=') || !str_starts_with($versioned, $canonical . '?')) {
        $mapOk = false;
        break;
    }
}
$check($mapOk, 'every import map entry maps a canonical JS path to its own versioned URL');
$check(isset($map['/assets/js/main.js'], $map['/assets/js/core/modal.js'], $map['/assets/js/core/ui.js'], $map['/assets/js/services/api.js']),
    'import map covers main.js, shared core modules and services');
$tag = asset_import_map_tag();
$tagJson = preg_match('#^<script type="importmap">(.*)</script>$#s', $tag, $tagMatch) === 1 ? json_decode($tagMatch[1], true) : null;
$check(is_array($tagJson) && isset($tagJson['imports']) && count($tagJson['imports']) === count($map)
    && ($tagJson['imports']['/assets/js/core/modal.js'] ?? null) === $map['/assets/js/core/modal.js'],
    'import map tag contains valid JSON matching all versioned module URLs');

$pages = require BASE_PATH . '/config/pages.php';
$pageModules = [];
foreach ($pages['shared'] ?? [] as $row) { $pageModules[] = $row[1]; }
foreach ($pages['account'] ?? [] as $row) { $pageModules[] = $row[1]; }
foreach ($pages['employee'] ?? [] as $row) { $pageModules[] = $row[1]; }
foreach ($pages['dashboards'] ?? [] as $row) { $pageModules[] = $row[0]; }
$missingPages = [];
foreach (array_unique($pageModules) as $module) {
    $key = '/assets/js/pages/' . $module . '.js';
    if (!isset($map[$key]) || !$exists('public' . $key)) {
        $missingPages[] = $module;
    }
}
$check($missingPages === [], 'all Admin, IT Staff and Employee page modules are present in the import map' . ($missingPages ? ': ' . implode(', ', $missingPages) : ''));

$resolveRelative = static function (string $fromRelative, string $specifier): string {
    $parts = array_values(array_filter(explode('/', dirname($fromRelative)), static fn (string $p): bool => $p !== '' && $p !== '.'));
    foreach (explode('/', $specifier) as $part) {
        if ($part === '' || $part === '.') { continue; }
        if ($part === '..') { array_pop($parts); continue; }
        $parts[] = $part;
    }
    return '/assets/js/' . implode('/', $parts);
};
$unresolved = [];
$bareImports = [];
$importCount = 0;
$jsRoot = BASE_PATH . '/public/assets/js';
$iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($jsRoot, FilesystemIterator::SKIP_DOTS));
foreach ($iterator as $file) {
    if (!$file->isFile() || !in_array(strtolower($file->getExtension()), ['js', 'mjs'], true)) { continue; }
    $relative = str_replace('\\', '/', substr($file->getPathname(), strlen($jsRoot) + 1));
    $source = (string) file_get_contents($file->getPathname());
    if (preg_match_all('/(?:^|[;\s])(?:import|export)\s+(?:[^;\'"]*?\s+from\s+)?[\'"]([^\'"]+)[\'"]/m', $source, $matches)) {
        foreach ($matches[1] as $specifier) {
            $importCount++;
            if (str_starts_with($specifier, './') || str_starts_with($specifier, '../')) {
                $target = $resolveRelative($relative, $specifier);
                if (!isset($map[$target]) || !$exists('public' . $target)) {
                    $unresolved[] = $relative . ' -> ' . $specifier;
                }
            } elseif (!str_starts_with($specifier, '/')) {
                $bareImports[] = $relative . ' -> ' . $specifier;
            } else {
                $target = preg_replace('/[?#].*$/', '', $specifier);
                if (!isset($map[$target]) || !$exists('public' . $target)) {
                    $unresolved[] = $relative . ' -> ' . $specifier;
                }
            }
        }
    }
}
$check($importCount > 100, 'scanned static imports and re-exports across JS modules (' . $importCount . ' found)');
$check($unresolved === [], 'every static import, nested import and re-export resolves to a versioned import map entry' . ($unresolved ? ': ' . implode('; ', array_slice($unresolved, 0, 5)) : ''));
$check($bareImports === [], 'no bare module specifiers require an external dependency' . ($bareImports ? ': ' . implode('; ', array_slice($bareImports, 0, 5)) : ''));

// ---------- C. Layouts and entry module ----------
$appLayout = $read('app/Views/layouts/app.php');
$authLayout = $read('app/Views/layouts/auth.php');
foreach (['app' => $appLayout, 'auth' => $authLayout] as $name => $layout) {
    $mapPos = strpos($layout, 'asset_import_map_tag()');
    $modulePos = strpos($layout, 'type="module"');
    $check($mapPos !== false && $modulePos !== false && $mapPos < $modulePos, "{$name} layout emits the import map before the module script");
    $check(str_contains($layout, 'name="itams-build"') && str_contains($layout, 'asset_build_version()'), "{$name} layout exposes the deployment build fingerprint");
}
$recoveryPos = strpos($appLayout, "asset('js/startup-recovery.js')");
$mainPos = strpos($appLayout, "asset('js/main.js')");
$check($recoveryPos !== false && $mainPos !== false && $recoveryPos < $mainPos, 'app layout loads startup-recovery.js before main.js');
$check(str_contains($appLayout, "vendor/bootstrap/js/bootstrap.bundle.min.js") && str_contains($appLayout, "asset('js/app.js')"),
    'existing classic scripts remain in place');

$mainJs = $read('public/assets/js/main.js');
$check(str_contains($mainJs, "const pageUrl = '/assets/js/pages/' + moduleName + '.js';") && !str_contains($mainJs, "import.meta.url).searchParams.get('v')"),
    'main.js dynamically imports page modules by canonical URL (import map versions each page module itself)');
$check(str_contains($mainJs, 'const moduleName = PAGE_ALIASES[page] || page;'), 'page module aliases are preserved');
$check(str_contains($mainJs, "typeof window.itamsStartupFail === 'function'") && str_contains($mainJs, 'window.itamsStartupFail(err)')
    && str_contains($mainJs, 'if (startupFailed) { return; }') && str_contains($mainJs, 'body.replaceChildren(errorState());'),
    'page import/mount failures hand off to the recovery panel with a fallback to the existing inline error');

// ---------- D. Service worker ----------
$sw = $read('public/sw.js');
$check(str_contains($sw, "const VERSION = 'v1.1.0'"), 'service worker version is bumped so obsolete ITAMS caches are removed on activation');
$cfStart = strpos($sw, 'function isCacheFirstAsset') ?: 0;
$cfEnd = strpos($sw, 'function isNetworkFirstAsset') ?: strlen($sw);
$cacheFirstFn = substr($sw, $cfStart, $cfEnd - $cfStart);
$check(str_contains($cacheFirstFn, "url.searchParams.has('v') && /\\.(css|js|mjs)$/i.test(p)"),
    'versioned CSS/JS/ES modules are cache-first immutable assets');
$check(str_contains($cacheFirstFn, "p.startsWith('/assets/icons/')") && str_contains($cacheFirstFn, "p.startsWith('/assets/fonts/')")
    && str_contains($cacheFirstFn, 'isPublicStaticImage(p)'), 'existing cache-first allow-list is preserved');
$check(str_contains($sw, "function rejectHtmlForScriptOrStyle(") && str_contains($sw, 'isHtmlBody(') && str_contains($sw, 'response.clone().text()'),
    'service worker rejects HTML error/challenge bodies for JS/CSS even when MIME is wrong');
$check(str_contains($sw, 'await caches.match(request)') && str_contains($sw, 'async function deleteCachedRequest(')
    && str_contains($sw, 'await deleteCachedRequest(request)') && str_contains($sw, 'key.startsWith(CACHE_PREFIX)'),
    'cache-first uses exact request URL matching (including ?v=) and discards invalid cached entries across ITAMS caches');
$check(str_contains($sw, 'if (cached && isCacheableResponse(url, cached)) { return cached; }')
    && substr_count($sw, 'deleteCachedRequest(request)') >= 2,
    'network-first offline fallback only returns validated cached assets');
$check(str_contains($sw, "if (request.method !== 'GET') { return; }") && str_contains($sw, 'isPrivateRequest(url)')
    && !str_contains(substr($sw, strpos($sw, 'async function handleNavigation') ?: 0, 420), 'cache.put'),
    'service worker still never caches API/auth/non-GET requests or HTML navigations');
$check(str_contains($sw, "addEventListener('push'") && str_contains($sw, "addEventListener('notificationclick'")
    && str_contains($sw, "addEventListener('pushsubscriptionchange'"), 'web push handlers are preserved');
$check(substr_count($sw, 'skipWaiting()') === 1 && str_contains($sw, "data.type === 'itams:skip-waiting'"),
    'service worker activation remains explicit (no automatic skipWaiting)');
$activateStart = strpos($sw, "addEventListener('activate'") ?: 0;
$activateBlock = substr($sw, $activateStart, 900);
$check(str_contains($activateBlock, "key.startsWith(CACHE_PREFIX)") && str_contains($activateBlock, 'caches.delete(key)') && str_contains($activateBlock, 'keep.includes(key)'),
    'activation removes only obsolete ITAMS caches');

// ---------- E. Startup recovery ----------
$sr = $read('public/assets/js/startup-recovery.js');
$check($exists('public/assets/js/startup-recovery.js') && !preg_match('/^\s*(?:import|export)\s/m', $sr),
    'startup-recovery.js is a standalone classic script with no module imports');
$check(str_contains($sr, 'TIMEOUT_MS = 15000') && str_contains($sr, 'MutationObserver') && str_contains($sr, "aria-busy"),
    'startup recovery detects a 15s timeout and watches for late completion');
$check(str_contains($sr, "addEventListener('error'") && str_contains($sr, "'unhandledrejection'") && str_contains($sr, 'isModuleUrl('),
    'startup recovery listens for module load and initialisation errors');
$check(str_contains($sr, "button.textContent = 'Retry'") && str_contains($sr, "window.confirm(") && str_contains($sr, 'dirty = true')
    && str_contains($sr, 'window.location.replace(url.toString())') && str_contains($sr, "_itams_retry"),
    'Retry is manual, warns about unsaved input and navigates with GET instead of repeating POST');
$check(str_contains($sr, 'empty-state empty-state--error') && str_contains($sr, 'empty-state__icon--danger') && str_contains($sr, 'btn btn-primary'),
    'startup recovery uses the existing design-system error state');
$check(!str_contains($sr, 'location.reload()') && !str_contains($sr, 'setInterval('),
    'startup recovery never auto-reloads or loops');
$check(str_contains($sr, 'window.itamsStartupFail = function ()') && str_contains($sr, 'if (settled || !isPending()) { return false; }')
    && str_contains($sr, 'failed = true;') && str_contains($sr, 'if (!settled && !failed && !isPending()) { settle(); }')
    && str_contains($sr, 'return Boolean(recoveryNode);'),
    'recovery panel has a main.js failure hook that keeps the Retry state until the user retries');

// ---------- F. Deployment update detection ----------
$pwa = $read('public/assets/js/core/pwa.js');
$check(str_contains($pwa, "const BUILD_VERSION_PATH = '/app-version'") && str_contains($pwa, 'BUILD_CHECK_MS')
    && str_contains($pwa, 'fetch(BUILD_VERSION_PATH') && str_contains($pwa, "cache: 'no-store'"),
    'PWA client checks the deployment fingerprint endpoint with no-store');
$check(str_contains($pwa, 'name="itams-build"') && str_contains($pwa, 'offerBuildUpdate(') && str_contains($pwa, 'promptState.buildUpdate')
    && str_contains($pwa, 'reloadOnce(version)'),
    'PWA client offers and applies asset-only deployment updates');
$busyStart = strpos($pwa, 'function isBusyOrDirty()') ?: 0;
$busyFn = substr($pwa, $busyStart, 900);
$check(str_contains($pwa, 'function isLoadingWithinGrace()') && str_contains($pwa, 'LOADING_GRACE_MS = 15000')
    && str_contains($pwa, 'performance.now() < LOADING_GRACE_MS'),
    'loading state is only protected during a short grace period, never blocks updates forever');
$check(!str_contains($busyFn, 'loading-state') && !str_contains($busyFn, "getAttribute('aria-busy')"),
    'a stuck loading indicator no longer blocks the update prompt/reload');
$check(str_contains($busyFn, 'activeMutations') && str_contains($busyFn, 'dialog[open]') && str_contains($busyFn, 'formSnapshots'),
    'unsaved forms and in-flight transactions still block update reloads');
$check(str_contains($pwa, "const UPDATE_LATER_KEY") && str_contains($pwa, 'sessionSet(UPDATE_LATER_KEY, promptState.version)')
    && str_contains($pwa, 'Date.now() - previousAt < 30000'),
    'later dismissal and reload-loop protection are preserved');
$check(str_contains($pwa, 'initDeploymentWatcher();') && str_contains($pwa, "addEventListener('visibilitychange'")
    && str_contains($pwa, "window.addEventListener('focus'") && str_contains($pwa, 'setInterval(() => { void checkForDeployment(); }, BUILD_CHECK_MS)'),
    'deployment checks run on visibility/focus changes and throttled intervals');

$routes = $read('routes/web.php');
$controller = $read('app/Http/Controllers/PageController.php');
$index = $read('public/index.php');
$check(str_contains($routes, "\$router->get('/app-version', PageController::class, 'appVersion')")
    && str_contains($controller, 'function appVersion(') && str_contains($controller, "'version' => asset_build_version()"),
    'public /app-version endpoint exposes only the deployment fingerprint');
$check(str_contains($index, "header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0')"),
    'authenticated web pages send explicit no-store cache headers');

// ---------- G. Existing manifest/layout compatibility ----------
$check($exists('public/sw.js') && str_contains($read('public/.htaccess'), 'Cache-Control "public, max-age=0, must-revalidate"'),
    'existing static asset revalidation headers remain');
$check(str_contains($appLayout, "asset('css/pwa.css')") && str_contains($authLayout, "asset('css/pwa.css')"),
    'existing PWA stylesheet links remain in both layouts');

echo $fail === 0 ? 'ALL ASSET CHECKS PASSED' . PHP_EOL : ($fail . ' ASSET CHECK(S) FAILED' . PHP_EOL);
exit($fail === 0 ? 0 : 1);
