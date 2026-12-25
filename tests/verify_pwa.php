<?php
declare(strict_types=1);

/**
 * php tests/verify_pwa.php
 * Offline static checks for the ITAMS PWA layer: manifest + icons, layout/auth integration, service worker caching
 * boundaries (push preserved, private data never cached), offline fallback page, update/install/connectivity flows,
 * hosting .htaccess MIME rules and no hard-coded production hostname.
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

// ---------- A. Manifest ----------
$manifestRaw = $read('public/manifest.webmanifest');
$manifest = json_decode($manifestRaw, true);
$check(is_array($manifest), 'manifest.webmanifest is valid JSON');
$check(is_array($manifest)
    && ($manifest['name'] ?? '') === 'IT Asset Management System'
    && ($manifest['short_name'] ?? '') === 'ITAMS'
    && is_string($manifest['description'] ?? null) && $manifest['description'] !== '',
    'manifest has required name, short_name and description');
$check(is_array($manifest)
    && ($manifest['id'] ?? '') === '/'
    && ($manifest['start_url'] ?? '') === '/'
    && ($manifest['scope'] ?? '') === '/'
    && ($manifest['display'] ?? '') === 'standalone'
    && ($manifest['orientation'] ?? '') === 'any',
    'manifest has stable id, root start_url/scope, standalone display and any orientation');
$check(is_array($manifest)
    && preg_match('/^#[0-9a-f]{6}$/i', (string) ($manifest['background_color'] ?? '')) === 1
    && preg_match('/^#[0-9a-f]{6}$/i', (string) ($manifest['theme_color'] ?? '')) === 1,
    'manifest defines hex background_color and theme_color');
$icons = is_array($manifest) && is_array($manifest['icons'] ?? null) ? $manifest['icons'] : [];
$byPurpose = static function (string $sizes, string $purpose) use ($icons): ?array {
    foreach ($icons as $i) {
        if (($i['sizes'] ?? '') === $sizes && in_array($purpose, explode(' ', (string) ($i['purpose'] ?? 'any')), true)) {
            return $i;
        }
    }
    return null;
};
$i192 = $byPurpose('192x192', 'any');
$i512 = $byPurpose('512x512', 'any');
$imask = $byPurpose('512x512', 'maskable');
$check($i192 && $i512 && $imask && ($i192['type'] ?? '') === 'image/png' && ($i512['type'] ?? '') === 'image/png' && ($imask['type'] ?? '') === 'image/png',
    'manifest declares 192, 512 and maskable 512 PNG icons');

foreach ([
    'public/assets/icons/icon-192.png' => [192, 192],
    'public/assets/icons/icon-512.png' => [512, 512],
    'public/assets/icons/icon-maskable-512.png' => [512, 512],
    'public/assets/icons/apple-touch-icon-180.png' => [180, 180],
] as $rel => [$w, $h]) {
    $ok = $exists($rel);
    $size = $ok ? @getimagesize(BASE_PATH . '/' . $rel) : false;
    $check($ok && is_array($size) && $size[0] === $w && $size[1] === $h && $size[2] === IMAGETYPE_PNG,
        basename($rel) . " exists and is a real {$w}x{$h} PNG");
}
foreach ($icons as $icon) {
    $src = (string) ($icon['src'] ?? '');
    $check($src !== '' && $src[0] === '/' && $exists('public' . $src), 'manifest icon resolves: ' . $src);
}
$check(!str_contains($manifestRaw, 'freehosting.dev') && !preg_match('/https?:\/\//i', $manifestRaw),
    'manifest does not hard-code a production hostname');

// ---------- B. Layout, auth and install entry ----------
foreach (['app/Views/layouts/app.php' => 'app', 'app/Views/layouts/auth.php' => 'auth'] as $layout => $kind) {
    $html = $read($layout);
    $check(str_contains($html, 'rel="manifest"') && str_contains($html, '/manifest.webmanifest'), "{$kind} layout links the manifest");
    $check(str_contains($html, 'name="theme-color"') && str_contains($html, 'id="itams-theme-color"'), "{$kind} layout has theme-color meta");
    $check(str_contains($html, 'apple-touch-icon') && str_contains($html, 'apple-touch-icon-180.png') && str_contains($html, 'apple-mobile-web-app-capable'), "{$kind} layout has iOS standalone/meta icon tags");
    $check(str_contains($html, 'viewport-fit=cover'), "{$kind} layout enables safe-area viewport");
    $check(str_contains($html, "asset('css/pwa.css')"), "{$kind} layout loads pwa.css");
}
$appLayout = $read('app/Views/layouts/app.php');
$authLayout = $read('app/Views/layouts/auth.php');
$check(str_contains($appLayout, 'main.js') && str_contains($appLayout, 'pwa.css'), 'app layout keeps main.js and adds PWA styles');
$check(str_contains($authLayout, 'pwa-auth.js') && str_contains($authLayout, 'pwa.css'), 'auth layout registers manifest/SW through pwa-auth.js');
$topbar = $read('app/Views/components/topbar.php');
$settingsPage = $read('app/Views/pages/shared/account/settings.php');
$check(!str_contains($topbar, 'data-pwa-install')
    && str_contains($settingsPage, "'install'")
    && is_file(BASE_PATH . '/public/assets/js/pages/shared/account/settings/install.js')
    && str_contains($read('public/assets/js/pages/shared/account/settings.js'), 'install'),
    'Install App lives in its own Settings section (removed from profile dropdown)');
$main = $read('public/assets/js/main.js');
$check(str_contains($main, "import { initPwa } from './core/pwa.js'") && str_contains($main, 'initPwa();') && str_contains($main, 'initPush();'),
    'main.js initializes PWA alongside existing push bootstrap');
$helpers = $read('app/Core/helpers.php');
$check(str_contains($helpers, 'itams-theme-color'), 'theme_boot updates the browser theme-color before first paint');

// ---------- C. Service worker: push preserved + narrow caching ----------
$sw = $read('public/sw.js');
$check(str_contains($sw, "addEventListener('push'") && str_contains($sw, "addEventListener('notificationclick'")
    && str_contains($sw, "addEventListener('pushsubscriptionchange'") && str_contains($sw, 'showNotification('),
    'service worker preserves Web Push display, click and subscription-change handlers');
$check(str_contains($sw, "addEventListener('fetch'") && str_contains($sw, 'handleNavigation') && str_contains($sw, 'offlineFallback'),
    'service worker adds fetch handling with offline navigation fallback');
$check(str_contains($sw, "const OFFLINE_URL = '/offline.html'") && str_contains($sw, 'data-itams-offline') && str_contains($sw, '__test|aes\\.js'),
    'service worker caches offline.html and rejects hosting challenge pages');
$installBlock = substr($sw, strpos($sw, "addEventListener('install'") ?: 0, 900);
$check(!str_contains($installBlock, 'skipWaiting()'), 'install does not auto skipWaiting (update prompt controls activation)');
$check(substr_count($sw, 'skipWaiting()') === 1 && str_contains($sw, "data.type === 'itams:skip-waiting'"),
    'skipWaiting is called only from the explicit update message');
$check(str_contains($sw, "const VERSION = 'v") && str_contains($sw, "'itams-static-' + VERSION") && str_contains($sw, "'itams-runtime-' + VERSION"),
    'sw caches use versioned ITAMS cache names');
$check(str_contains($sw, "key.startsWith(CACHE_PREFIX)") && str_contains($sw, '!keep.includes(key)') && str_contains($sw, 'caches.delete(key)'),
    'activate removes obsolete ITAMS caches only');
$cfStart = strpos($sw, 'function isCacheFirstAsset') ?: 0;
$cacheFirst = substr($sw, $cfStart, (strpos($sw, 'function isNetworkFirstAsset') ?: strlen($sw)) - $cfStart);
$check(str_contains($cacheFirst, "p.startsWith('/assets/icons/')") && str_contains($cacheFirst, "p.startsWith('/assets/fonts/')")
    && str_contains($cacheFirst, "url.searchParams.has('v')") && str_contains($cacheFirst, 'isPublicStaticImage(p)')
    && str_contains($cacheFirst, 'p === DEFAULT_ICON')
    && str_contains($sw, "const DEFAULT_ICON = '/assets/images/notification-icon.png'")
    && str_contains($sw, "pathname.startsWith('/assets/images/auth/')")
    && str_contains($sw, "pathname.startsWith('/assets/images/placeholders/')"),
    'cache-first allow-list is limited to icons, local fonts, logo icon and known public versioned image folders');
$check(str_contains($sw, "if (/\\b(no-store|private)\\b/.test(cc)) { return false; }") && str_contains($sw, "trim() === '*'"),
    'cacheable responses reject Cache-Control private/no-store and Vary:* headers');
$networkFirst = substr($sw, strpos($sw, 'function isNetworkFirstAsset') ?: 0, 900);
$check(str_contains($networkFirst, "request.destination === 'style'") && str_contains($networkFirst, "request.destination === 'script'")
    && str_contains($networkFirst, '/assets/js/') && str_contains($networkFirst, '/assets/vendor/')
    && str_contains($networkFirst, "if (url.pathname.startsWith('/assets/images/') && !isPublicStaticImage(url.pathname)) { return false; }"),
    'CSS, JS/ES modules and vendor components use network-first; non-public images are never intercepted');
$nav = substr($sw, strpos($sw, 'async function handleNavigation') ?: 0, 420);
$check(str_contains($nav, 'fetch(request') && !str_contains($nav, 'cache.put') && !str_contains($nav, 'caches.open'),
    'navigation handler is network-only and never caches HTML');
$check(str_contains($sw, "if (request.method !== 'GET') { return; }") && str_contains($sw, 'isPrivateRequest(url)')
    && str_contains($sw, "p === '/api'") && str_contains($sw, "p === '/login'") && str_contains($sw, "p === '/logout'")
    && str_contains($sw, "p === '/reset-password'"),
    'service worker never intercepts API/auth/write requests for caching');
$check(str_contains($sw, "response.ok && response.status !== 200") === false && str_contains($sw, 'response.status !== 200')
    && str_contains($sw, "response.type !== 'basic'") && str_contains($sw, 'response.redirected') && str_contains($sw, 'text/html'),
    'cached responses must be successful, non-redirected expected MIME (no HTML/challenge/errors)');
$check(!preg_match('/cache\.put\([^)]*request.*navigate/i', $sw), 'no navigation request is stored in a cache');
$check(!str_contains($sw, 'freehosting.dev'), 'service worker has no hard-coded production hostname');

// ---------- D. Offline page ----------
$offline = $read('public/offline.html');
$check(str_contains($offline, 'data-itams-offline') && stripos($offline, "You're offline") !== false
    && stripos($offline, 'Check your internet connection and try again.') !== false && stripos($offline, 'Retry') !== false,
    'offline page has self-contained copy and Retry button');
$check(substr_count($offline, '<style>') === 1 && !preg_match('/(?:src|href)\s*=\s*["\']https?:/i', $offline),
    'offline page is self-contained (inline CSS/SVG, no external assets)');
$check(str_contains($offline, 'data-theme') && str_contains($offline, 'prefers-color-scheme: dark') && str_contains($offline, 'location.reload()'),
    'offline page supports light/dark and retries only on click');
$check(stripos($offline, 'window.location.reload()') !== false && substr_count($offline, 'location.reload()') === 1,
    'offline page never auto-reloads or auto-resubmits');

// ---------- E. PWA client module ----------
$pwa = $read('public/assets/js/core/pwa.js');
$check(str_contains($pwa, "'Application update available.'") && str_contains($pwa, "'Update Now'") && str_contains($pwa, "'Later'"),
    'update prompt has exact message and Update Now / Later actions');
$check(str_contains($pwa, 'isBusyOrDirty') && str_contains($pwa, 'dialog[open]') && str_contains($pwa, 'activeMutations')
    && str_contains($pwa, 'formSnapshots'), 'update reload is blocked while forms are dirty/transactions are in flight');
$check(str_contains($pwa, 'controllerchange') && str_contains($pwa, "itams:sw-activated") && str_contains($pwa, 'RELOADED_KEY')
    && str_contains($pwa, 'reloading'), 'update activation is coordinated across tabs and guarded against reload loops');
$check(str_contains($pwa, 'UPDATE_LATER_KEY') && str_contains($pwa, "sessionSet(UPDATE_LATER_KEY, promptState.version)"),
    'Later dismissal suppresses the same update for the tab session');
$check(str_contains($pwa, 'if (!e.isTrusted) { return; }') && str_contains($pwa, 'Date.now() - previousAt < 30000')
    && str_contains($pwa, 'setInterval(checkForUpdate, SW_UPDATE_CHECK_MS)'),
    'dirty tracking ignores programmatic edits; reload guard expires stale markers; updates are rechecked periodically');
$check(str_contains($pwa, "beforeinstallprompt") && str_contains($pwa, "appinstalled") && str_contains($pwa, 'deferredPrompt') && str_contains($pwa, 'installed = true'),
    'Install App uses beforeinstallprompt/appinstalled with no fake dialog');
$check(str_contains($pwa, "display-mode: standalone") && str_contains($pwa, 'navigator.standalone') && str_contains($pwa, 'INSTALL_DISMISS_KEY'),
    'install item hides in standalone/after install and respects dismissals');
$check(str_contains($pwa, 'Add to Home Screen') && str_contains($pwa, 'Open the Share menu') && str_contains($pwa, 'Confirm') && str_contains($pwa, 'openModal('),
    'iOS/Safari shows manual Share-sheet instructions in the existing modal');
$check(str_contains($pwa, "const OFFLINE_TEXT = \"You're offline. Some features are unavailable.\"")
    && str_contains($pwa, "const ONLINE_TEXT = 'Internet connection restored.'"),
    'connectivity toasts use exact offline/restored copy');
$check(str_contains($pwa, "addEventListener('offline'") && str_contains($pwa, "addEventListener('online'")
    && str_contains($pwa, 'itams:network-error') && str_contains($pwa, 'itams:network-ok') && str_contains($pwa, 'offlineNotified'),
    'connectivity indicator combines navigator events and real API failures without duplicates');
$check(str_contains($pwa, 'FALLBACK_MANIFEST') && str_contains($pwa, 'new Blob(') && str_contains($pwa, 'application/manifest+json')
    && str_contains($pwa, 'absoluteManifest') && str_contains($pwa, 'URL.createObjectURL'),
    'manifest resilience validates MIME/content and builds a Blob fallback with absolute URLs');
$check(str_contains($pwa, 'registerServiceWorker') && !str_contains($pwa, 'serviceWorker.register('),
    'client reuses pushService registration (no duplicate service worker registration)');
$check(str_contains($pwa, '__test|aes\\.js') && str_contains($pwa, 'text/html'), 'manifest validation detects hosting challenge HTML');
foreach (['name', 'short_name', 'description', 'start_url', 'scope', 'display', 'background_color', 'theme_color'] as $key) {
    if (is_array($manifest) && isset($manifest[$key]) && is_string($manifest[$key])) {
        $check(str_contains($pwa, (string) $manifest[$key]), "Blob fallback data matches manifest {$key}");
    }
}
foreach ($icons as $icon) {
    $check(str_contains($pwa, (string) $icon['src']), 'Blob fallback data matches icon ' . $icon['src']);
}
$check(!str_contains($pwa, 'freehosting.dev'), 'PWA client has no hard-coded production hostname');

// ---------- F. Support modules / styles ----------
$api = $read('public/assets/js/services/api.js');
$check(str_contains($api, "emit('itams:api-start'") && str_contains($api, "emit('itams:api-settle'")
    && str_contains($api, "emit('itams:network-error'") && str_contains($api, "emit('itams:network-ok'"),
    'api.js emits request lifecycle and connectivity events');
$check(str_contains($api, "throw new FormError(fields, message)") && str_contains($api, "res.status === 401") && str_contains($api, "window.location.assign('/login')"),
    'api.js preserves FormError and 401 login redirect behaviour');
$push = $read('public/assets/js/services/pushService.js');
$check(str_contains($push, "const SW_URL = '/sw.js'") && str_contains($push, "scope: '/', updateViaCache: 'none'")
    && str_contains($push, 'Notification.requestPermission()'),
    'pushService keeps one SW registration, updateViaCache none, permission only on user action');
$toastJs = $read('public/assets/js/core/toast.js');
$check(str_contains($toastJs, 'export function toastHost()') && str_contains($toastJs, "querySelector('.toasts')"),
    'shared toast host is reused by PWA and existing toasts');
$css = $read('public/assets/css/pwa.css');
$check(str_contains($css, 'env(safe-area-inset-top') && str_contains($css, 'env(safe-area-inset-bottom')
    && str_contains($css, 'display-mode: standalone') && str_contains($css, '[data-pwa-install][hidden]')
    && str_contains($css, '.pwa-install {') && str_contains($css, 'display: flex;'),
    'pwa.css adds safe-area/standalone polish, flex install item and keeps it hidden by default');
$check(str_contains($css, '--primary') && str_contains($css, '--surface-primary') && str_contains($css, '--text-primary'),
    'pwa.css uses existing design tokens (light/dark)');
$check(str_contains($read('public/assets/js/pwa-auth.js'), 'initPwa({ ui: false })'), 'pwa-auth only registers manifest/SW (no app-only UI)');

// ---------- G. Hosting rules ----------
$htaccess = $read('public/.htaccess');
$check(str_contains($htaccess, 'AddType application/manifest+json .webmanifest') && str_contains($htaccess, 'AddType text/javascript .js .mjs')
    && str_contains($htaccess, 'AddType font/woff2 .woff2'),
    'public/.htaccess adds manifest, service worker/JS and font MIME types');
$check(str_contains($htaccess, 'Header set Cache-Control "no-cache, no-store, must-revalidate"') && str_contains($htaccess, 'Service-Worker-Allowed'),
    'public/.htaccess prevents stale service worker caching');
$check(str_contains($htaccess, "RewriteCond %{REQUEST_FILENAME} -f") && str_contains($htaccess, 'RewriteRule ^ - [L]')
    && str_contains($htaccess, 'RewriteRule ^ index.php [L,QSA]') && str_contains($htaccess, 'RewriteRule ^index\.php$ - [L,NC]'),
    'existing static-file bypass and front-controller routing are preserved');
$rootHt = $read('.htaccess');
$check(str_contains($rootHt, 'RewriteRule ^(.*)$ public/$1 [L,QSA]'), 'root .htaccess still routes every request into public/');

// ---------- H. Auth/RBAC behavior untouched ----------
$webRoutes = $read('routes/web.php');
$pageController = $read('app/Http/Controllers/PageController.php');
$check(str_contains($webRoutes, "\$router->get('/', PageController::class, 'home');")
    && str_contains($webRoutes, "\$router->get('/login', AuthController::class, 'login');")
    && str_contains($pageController, "Auth::check() ? Auth::home() : '/login'"),
    'root/login routing still delegates to the existing auth redirect (auth/RBAC behavior preserved)');
$webIndex = $read('public/index.php');
$check(str_contains($webIndex, 'PortalGuard') && str_contains($webIndex, 'ApiKernel') && str_contains($webIndex, '"/api"'),
    'front controller still separates REST API and guarded web routes');

echo $fail === 0 ? 'ALL PWA CHECKS PASSED' . PHP_EOL : ($fail . ' PWA CHECK(S) FAILED' . PHP_EOL);
exit($fail === 0 ? 0 : 1);
