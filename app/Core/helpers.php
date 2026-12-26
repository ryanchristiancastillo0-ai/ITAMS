<?php
declare(strict_types=1);

function e(mixed $value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/**
 * Confidential person reference shared with public/assets/js/core/idMask.js.
 * Deterministic FNV-1a (32-bit) digest of "itams-person-v1:<id>" -> "P-xxxxxx".
 * Used for employee/user IDs in display text, links, exports and audit records.
 */
function mask_person_id(?string $id): string
{
    $s = 'itams-person-v1:' . (string) $id;
    $h = 0x811c9dc5;
    for ($i = 0, $n = strlen($s); $i < $n; $i++) {
        $h ^= ord($s[$i]);
        $h = ($h * 0x01000193) & 0xFFFFFFFF;
    }
    return 'P-' . substr(str_pad(dechex($h), 8, '0', STR_PAD_LEFT), 0, 6);
}

/** True when a route parameter is a masked person/record reference (P-xxxxxx). */
function is_masked_person_id(?string $value): bool
{
    return preg_match('/^P-[0-9a-f]{6}$/', (string) $value) === 1;
}

/**
 * Mask the record ID segment in a known internal detail path while leaving list/new paths untouched.
 * Mirrors maskRecordUrl() in public/assets/js/core/idMask.js so notification links never expose raw IDs.
 */
function mask_record_url(?string $path): ?string
{
    if ($path === null || $path === '') {
        return $path;
    }
    $shared = '(?:\\/(?:admin|it-staff))?';
    $rules = [
        ['~^(' . $shared . '\\/inventory\\/(?:receiving|count|assets|supplies))\\/([^/?#]+)(.*)$~', ['new']],
        ['~^(' . $shared . '\\/(?:requests|assignments|issuance|transfers|returns|maintenance\\/(?:incidents|repairs|retirement)|organization\\/(?:employees|clearance)))\\/([^/?#]+)(.*)$~', []],
        ['~^(\\/(?:employee\\/)?my-requests)\\/([^/?#]+)(.*)$~', ['create']],
    ];
    foreach ($rules as [$re, $skip]) {
        if (preg_match($re, $path, $m) === 1) {
            if (in_array($m[2], $skip, true) || is_masked_person_id($m[2])) {
                return $path;
            }
            return $m[1] . '/' . mask_person_id($m[2]) . $m[3];
        }
    }
    return $path;
}

/**
 * Modification version of one local file under public/assets, cached for the current request.
 * The value changes when the file changes and stays stable while it is unchanged.
 */
function asset_version(string $relativePath): ?string
{
    static $versions = [];
    $relativePath = ltrim(str_replace('\\', '/', $relativePath), '/');
    if (array_key_exists($relativePath, $versions)) {
        return $versions[$relativePath];
    }
    if (!defined('BASE_PATH')) {
        return $versions[$relativePath] = null;
    }
    $file = BASE_PATH . '/public/assets/' . $relativePath;
    if (!is_file($file)) {
        return $versions[$relativePath] = null;
    }
    $mtime = @filemtime($file);
    if ($mtime === false) {
        return $versions[$relativePath] = null;
    }
    return $versions[$relativePath] = (string) $mtime;
}

/**
 * Public URL for a local asset, automatically versioned by its modification timestamp.
 * Existing query parameters are preserved (a caller-supplied v is replaced by the automatic version).
 * Fonts are intentionally not versioned here because their URLs are also referenced from CSS url() rules.
 */
function asset(string $path): string
{
    $clean = ltrim($path, '/');
    $fragment = '';
    $hashPos = strpos($clean, '#');
    if ($hashPos !== false) {
        $fragment = substr($clean, $hashPos);
        $clean = substr($clean, 0, $hashPos);
    }
    $query = '';
    $qPos = strpos($clean, '?');
    if ($qPos !== false) {
        $query = substr($clean, $qPos + 1);
        $clean = substr($clean, 0, $qPos);
    }
    $url = '/assets/' . $clean;
    $ext = strtolower(pathinfo($clean, PATHINFO_EXTENSION));
    $versioned = ['css', 'js', 'mjs', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'ico'];
    if (in_array($ext, $versioned, true)) {
        $version = asset_version($clean);
        if ($version !== null) {
            $params = $query === ''
                ? []
                : array_values(array_filter(
                    explode('&', $query),
                    static fn (string $part): bool => $part !== '' && preg_match('/^v(?:=|$)/', $part) !== 1
                ));
            $params[] = 'v=' . rawurlencode($version);
            $query = implode('&', $params);
        }
    }
    if ($query !== '') {
        $url .= '?' . $query;
    }
    return $url . $fragment;
}

/**
 * Import map for every local ES module under public/assets/js. Canonical module paths resolve to each
 * module's own versioned URL, so static imports, re-exports and dynamic imports all share one instance
 * and a changed nested module gets a new URL without touching its importers.
 *
 * @return array<string,string>
 */
function asset_import_map(): array
{
    static $map = null;
    if ($map !== null) {
        return $map;
    }
    $map = [];
    if (!defined('BASE_PATH')) {
        return $map;
    }
    $root = BASE_PATH . '/public/assets/js';
    if (!is_dir($root)) {
        return $map;
    }
    $rootLength = strlen($root) + 1;
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)
    );
    foreach ($iterator as $file) {
        if (!$file->isFile()) {
            continue;
        }
        $ext = strtolower($file->getExtension());
        if ($ext !== 'js' && $ext !== 'mjs') {
            continue;
        }
        $relative = str_replace('\\', '/', substr($file->getPathname(), $rootLength));
        $map['/assets/js/' . $relative] = asset('js/' . $relative);
    }
    ksort($map);
    return $map;
}

/** Inline import map tag for layouts; must appear before the first module script. */
function asset_import_map_tag(): string
{
    $map = asset_import_map();
    if ($map === []) {
        return '';
    }
    $json = json_encode(
        ['imports' => $map],
        JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
    );
    return $json === false ? '' : '<script type="importmap">' . $json . '</script>';
}

/**
 * Deployment fingerprint of local application assets and layouts. Used by the PWA client to detect
 * a deployment even when sw.js itself did not change. Stable between deployments.
 */
function asset_build_version(): string
{
    static $version = null;
    if ($version !== null) {
        return $version;
    }
    if (!defined('BASE_PATH')) {
        return $version = '0';
    }
    $entries = [];
    $assetRoot = BASE_PATH . '/public/assets';
    $scan = static function (string $dir, string $prefix) use (&$entries, $assetRoot): void {
        if (!is_dir($dir)) {
            return;
        }
        $baseLength = strlen($assetRoot) + 1;
        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS)
        );
        foreach ($iterator as $file) {
            if (!$file->isFile()) {
                continue;
            }
            $ext = strtolower($file->getExtension());
            if (!in_array($ext, ['css', 'js', 'mjs', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'ico'], true)) {
                continue;
            }
            $relative = str_replace('\\', '/', substr($file->getPathname(), $baseLength));
            $entries[] = $prefix . ':' . $relative . ':' . (string) asset_version($relative);
        }
    };
    $scan($assetRoot . '/js', 'asset');
    $scan($assetRoot . '/css', 'asset');
    $scan($assetRoot . '/vendor', 'asset');
    $scan($assetRoot . '/images', 'asset');
    foreach ([
        'public/sw.js',
        'app/Core/helpers.php',
        'app/Views/layouts/app.php',
        'app/Views/layouts/auth.php',
    ] as $rel) {
        $file = BASE_PATH . '/' . $rel;
        if (is_file($file)) {
            $entries[] = 'file:' . $rel . ':' . (string) @filemtime($file) . ':' . (string) @filesize($file);
        }
    }
    sort($entries);
    return $version = substr(hash('sha256', implode("\n", $entries)), 0, 16);
}

/**
 * Allowed image URL formats shared by avatars and product images: local absolute paths or HTTPS URLs;
 * rejects javascript:/data:/empty/invalid values and /null, /undefined artefacts.
 */
function image_url_is_valid(?string $url, int $maxLength = 1000): bool
{
    $url = trim((string) $url);
    if ($url === '' || strlen($url) > $maxLength || preg_match('/[\x00-\x20\x7F<>"\']/', $url) === 1) {
        return false;
    }
    if (in_array(strtolower($url), ['/null', '/undefined', 'null', 'undefined'], true)) {
        return false;
    }
    if ($url[0] === '/') {
        return !str_starts_with($url, '//') && !str_contains($url, '..') && preg_match('#^/[A-Za-z0-9._~!$&()*+,;=:@%/?\#-]+$#', $url) === 1;
    }
    return preg_match('#^https://#i', $url) === 1 && filter_var($url, FILTER_VALIDATE_URL) !== false;
}

/** Allowed avatar URL formats (delegates to the shared image validator). */
function avatar_url_is_valid(?string $url): bool
{
    return image_url_is_valid($url, 600);
}

/** Size name => pixel size for the shared avatar component. */
function avatar_sizes(): array
{
    return ['xs' => 24, 'sm' => 28, 'md' => 36, 'lg' => 44, 'xl' => 56, '2xl' => 72, '3xl' => 96];
}

/** HTML for the shared circular avatar with the local silhouette placeholder behind the image. */
function avatar_html(?string $url, ?string $name = '', string $size = 'md', string $class = '', bool $eager = false): string
{
    $sizes = avatar_sizes();
    $sizeKey = isset($sizes[$size]) ? $size : 'md';
    $px = $sizes[$sizeKey];
    $label = trim((string) $name);
    $decorative = $label === '';
    $classes = 'avatar avatar--' . $sizeKey . ($class !== '' ? ' ' . $class : '');
    $a11y = $decorative ? ' aria-hidden="true"' : ' role="img" aria-label="' . e($label . ' profile picture') . '"';
    $html = '<span class="' . e($classes) . '"' . $a11y . '>';
    $valid = avatar_url_is_valid($url) ? trim((string) $url) : '';
    if ($valid !== '') {
        $html .= '<img class="avatar__img" src="' . e($valid) . '" alt="" width="' . $px . '" height="' . $px . '" loading="' . ($eager ? 'eager' : 'lazy') . '" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.classList.add(\'is-failed\');if(this.parentElement){this.parentElement.classList.add(\'avatar--fallback\');}">';
    }
    return $html . '</span>';
}

/** Convenience wrapper used in PHP views: <?= renderAvatar($employee['avatarUrl'] ?? null, $employee['name'] ?? '', 'md') ?>. */
function renderAvatar(?string $url, ?string $name = '', string $size = 'md', string $class = '', bool $eager = false): string
{
    return avatar_html($url, $name, $size, $class, $eager);
}

/** Size name => pixel size for the shared product image component (rounded square). */
function product_image_sizes(): array
{
    return ['xs' => 28, 'sm' => 32, 'md' => 40, 'lg' => 48, 'xl' => 64, '2xl' => 96, 'detail' => 180];
}

/**
 * Local category illustration key for a product. Mirrors productPlaceholderKey() in
 * public/assets/js/core/productImage.js so PHP and JavaScript always resolve the same fallback.
 * $type is an optional specification hint (for example a network device's "Device type").
 */
function product_placeholder_key(?string $category, ?string $name = '', string $type = ''): string
{
    $cat = strtolower(trim((string) $category));
    $item = strtolower(trim((string) $name . ' ' . $type));
    $has = static fn (string $needle): bool => $needle !== '' && str_contains($item, $needle);

    // Category first: the catalog's category is authoritative, so a printer whose "Print type" is "Ink tank"
    // still gets the printer illustration and a network device is split by its device type.
    if (str_contains($cat, 'laptop') || str_contains($cat, 'notebook')) {
        return 'laptop';
    }
    if (str_contains($cat, 'desktop')) {
        return 'desktop';
    }
    if (str_contains($cat, 'monitor')) {
        return 'monitor';
    }
    if (str_contains($cat, 'printer')) {
        return 'printer';
    }
    if (str_contains($cat, 'keyboard')) {
        return 'keyboard';
    }
    if (str_contains($cat, 'mouse') || str_contains($cat, 'mice')) {
        return 'mouse';
    }
    if (str_contains($cat, 'paper')) {
        return 'paper';
    }
    if (str_contains($cat, 'cable')) {
        return 'cable';
    }
    if (str_contains($cat, 'clean')) {
        return 'cleaning-supply';
    }
    if (str_contains($cat, 'storage')) {
        return 'usb-drive';
    }
    if (str_contains($cat, 'ink') || str_contains($cat, 'toner')) {
        return $has('toner') ? 'toner' : 'ink';
    }
    if (str_contains($cat, 'network')) {
        if ($has('access point') || $has('unifi')) {
            return 'access-point';
        }
        if ($has('switch')) {
            return 'network-switch';
        }
        return 'router';
    }

    // No recognised category: fall back to product name / specification hints.
    if ($has('toner')) {
        return 'toner';
    }
    if ($has('ink')) {
        return 'ink';
    }
    if ($has('laptop') || $has('notebook') || $has('thinkpad') || $has('ideapad') || $has('vivobook') || $has('probook') || $has('latitude') || $has('aspire')) {
        return 'laptop';
    }
    if ($has('desktop') || $has('optiplex') || $has('prodesk') || $has('thinkcentre')) {
        return 'desktop';
    }
    if ($has('monitor')) {
        return 'monitor';
    }
    if ($has('printer') || $has('ecotank') || $has('pixma')) {
        return 'printer';
    }
    if ($has('keyboard')) {
        return 'keyboard';
    }
    if ($has('mouse')) {
        return 'mouse';
    }
    if ($has('paper')) {
        return 'paper';
    }
    if ($has('cable')) {
        return 'cable';
    }
    if ($has('clean')) {
        return 'cleaning-supply';
    }
    if ($has('flash drive') || $has('usb')) {
        return 'usb-drive';
    }
    if ($has('access point') || $has('unifi')) {
        return 'access-point';
    }
    if ($has('switch')) {
        return 'network-switch';
    }
    if ($has('router')) {
        return 'router';
    }
    return 'generic-product';
}

/**
 * HTML for the shared product image. The local category illustration is painted behind the photograph, so a
 * null/empty/invalid/failed URL never shows a broken icon and the container never changes size.
 */
function product_image_html(?string $url, ?string $name = '', string $category = '', string $size = 'md', string $class = '', bool $eager = false, string $type = ''): string
{
    $sizes = product_image_sizes();
    $sizeKey = isset($sizes[$size]) ? $size : 'md';
    $px = $sizes[$sizeKey];
    $label = trim((string) $name);
    $decorative = $label === '';
    $key = product_placeholder_key($category, $label, $type);
    $valid = image_url_is_valid($url) ? trim((string) $url) : '';
    $classes = 'product-image product-image--' . $sizeKey . ' product-image--' . $key . ($valid !== '' ? ' product-image--photo' : '') . ($class !== '' ? ' ' . $class : '');
    $a11y = $decorative ? ' aria-hidden="true"' : ' role="img" aria-label="' . e($label . ' product image') . '"';
    $html = '<span class="' . e($classes) . '"' . $a11y . '>';
    if ($valid !== '') {
        $html .= '<img class="product-image__img" src="' . e($valid) . '" alt="" width="' . $px . '" height="' . $px . '" loading="' . ($eager ? 'eager' : 'lazy') . '" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.classList.add(\'is-failed\');if(this.parentElement){this.parentElement.classList.add(\'product-image--fallback\');}">';
    }
    return $html . '</span>';
}

/** Convenience wrapper used in PHP views: <?= renderProductImage($product['imageUrl'] ?? null, $product['name'] ?? '', $category, 'md') ?>. */
function renderProductImage(?string $url, ?string $name = '', string $category = '', string $size = 'md', string $class = '', bool $eager = false, string $type = ''): string
{
    return product_image_html($url, $name, $category, $size, $class, $eager, $type);
}

/** Philippine Peso formatting. */
function peso(float|int $amount): string
{
    return '₱' . number_format((float) $amount, 2);
}

/** Philippine local date display, e.g. "Dec 18, 2026". */
function ph_date(string $isoDate): string
{
    return date('M j, Y', strtotime($isoDate));
}

/** Compact date for dense tables, e.g. "Dec 18". */
function ph_date_short(string $isoDate): string
{
    return date('M j', strtotime($isoDate));
}

/** Inline outline SVG icon (24px viewBox, 1.6 stroke, round caps). */
function icon(string $name, int $size = 20, string $class = ''): string
{
    static $paths = null;
    $paths ??= require BASE_PATH . '/app/Core/icons.php';
    $inner = $paths[$name] ?? $paths['box'];
    return sprintf(
        '<svg class="icon %s" width="%d" height="%d" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">%s</svg>',
        e($class),
        $size,
        $size,
        $inner
    );
}

/** Status badge with text label (never colour-only). */
function badge(string $status): string
{
    $tones = [
        'Available' => 'success', 'In Stock' => 'success', 'Approved' => 'success',
        'Assigned' => 'indigo', 'Completed' => 'indigo',
        'On Hold' => 'warning', 'Pending' => 'warning', 'Low Stock' => 'warning',
        'Under Repair' => 'orange',
        'Lost' => 'danger', 'Rejected' => 'danger', 'Out of Stock' => 'danger',
        'Retired' => 'neutral', 'Cancelled' => 'neutral',
    ];
    $tone = $tones[$status] ?? 'neutral';
    return '<span class="badge-status badge-status--' . $tone . '"><span class="badge-status__dot" aria-hidden="true"></span>' . e($status) . '</span>';
}

/** Demo mode (role buttons that skip the password) is OFF unless the server environment sets ITAMS_DEMO=1. Never enable it in production. */
function demo_mode(): bool
{
    return getenv('ITAMS_DEMO') === '1';
}

/** The application container (see app/bootstrap.php). Built on first use. */
function container(): \Itams\Core\Container
{
    static $container = null;
    return $container ??= require BASE_PATH . '/app/bootstrap.php';
}

/**
 * URL of an approved illustration under public/assets/images/, or null when the file is missing
 * (callers then render a neutral fallback surface instead of a broken image). Versioned by mtime for caching.
 */
function image_url(string $rel): ?string
{
    $rel = ltrim($rel, '/');
    $file = BASE_PATH . '/public/assets/images/' . $rel;
    return is_file($file) ? asset('images/' . $rel) : null;
}

/** <img> with explicit dimensions, or an empty string when the asset is missing. Empty $alt = decorative. */
function image_tag(string $rel, string $alt, int $w, int $h, string $class = '', bool $eager = false): string
{
    $url = image_url($rel);
    if ($url === null) {
        return '';
    }
    return sprintf(
        '<img class="%s" src="%s" alt="%s" width="%d" height="%d" decoding="async" %s>',
        e($class), e($url), e($alt), $w, $h,
        $eager ? 'fetchpriority="high"' : 'loading="lazy"'
    );
}

function csrf_token(): string
{
    return $_SESSION['csrf'] ??= bin2hex(random_bytes(16));
}

function csrf_field(): string
{
    return '<input type="hidden" name="_token" value="' . e(csrf_token()) . '">';
}

function csrf_valid(): bool
{
    $sent = $_POST['_token'] ?? '';
    return is_string($sent) && hash_equals(csrf_token(), $sent);
}

/**
 * Inline <head> script that applies the colour theme before the first paint (no white flash).
 * Order of precedence: the choice cached in this browser for this person, else the preference loaded at sign-in.
 * Right after sign-in the server value wins once, so a change made on another device is picked up.
 * Signed-out pages (login) follow the last theme used on this device.
 */
function theme_boot(): string
{
    $uid = Auth::check() ? (string) (Auth::user()['id'] ?? '') : '';
    $server = is_string($_SESSION['theme'] ?? null) ? $_SESSION['theme'] : '';
    $force = $uid !== '' && !empty($_SESSION['theme_force']);
    unset($_SESSION['theme_force']);
    $cfg = json_encode(['uid' => $uid, 'server' => $server, 'force' => $force], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
    return '<script>(function(c){var d=document.documentElement,ok=function(v){return v==="light"||v==="dark"||v==="system"},k="itams.theme."+(c.uid||"_last"),p="";'
        . 'try{p=localStorage.getItem(k)||"";if(c.force&&ok(c.server)){p=c.server;localStorage.setItem(k,p)}}catch(e){}'
        . 'if(!ok(p))p=ok(c.server)?c.server:"light";'
        . 'var dark=p==="dark"||(p==="system"&&window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches);'
        . 'd.setAttribute("data-bs-theme",dark?"dark":"light");d.style.colorScheme=dark?"dark":"light";d.dataset.themePref=p;d.dataset.themeUser=c.uid;'
        . 'var m=document.getElementById("itams-theme-color");if(m)m.setAttribute("content",dark?"#0f141b":"#2563d9");'
        . 'try{localStorage.setItem("itams.theme._last",p)}catch(e){}})(' . $cfg . ');</script>';
}

/** Which loading-placeholder shape suits a page module (see app/Views/components/skeleton.php). */
function skeleton_variant(string $page): string
{
    return match (true) {
        str_ends_with($page, '/dashboard') => 'dashboard',
        str_contains($page, 'settings') => 'settings',
        str_contains($page, '-details') || str_contains($page, '-new') || str_ends_with($page, 'report-issue') || str_ends_with($page, '/profile') => 'detail',
        default => 'list',
    };
}
