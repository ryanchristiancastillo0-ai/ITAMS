<?php
declare(strict_types=1);

/**
 * php tests/verify_product_image.php
 * Offline checks for the reusable product image component, shared image URL validation, local category
 * illustrations and the ProductImageSeeder rules (eligible seeded products only, deterministic, idempotent,
 * never overwrites an existing image_url, refuses production).
 */
define('BASE_PATH', dirname(__DIR__));
require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/autoload.php';

use Itams\Database\Env;
use Itams\Database\Seeders\ProductImageSeeder;
use Itams\Repositories\PdoProductRepository;

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) {
        $fail++;
    }
};

// ---------- A. Local category illustrations + stylesheet ----------
$keys = ['laptop', 'desktop', 'monitor', 'printer', 'router', 'network-switch', 'access-point', 'mouse', 'keyboard', 'ink', 'toner', 'paper', 'cable', 'cleaning-supply', 'usb-drive', 'generic-product'];
$missing = [];
foreach ($keys as $k) {
    $file = BASE_PATH . '/public/assets/images/placeholders/products/' . $k . '.svg';
    if (!is_file($file) || !str_contains((string) file_get_contents($file), '<svg')) {
        $missing[] = $k;
    }
}
$check($missing === [], 'all 16 local product placeholder SVGs exist');
$css = (string) @file_get_contents(BASE_PATH . '/public/assets/css/product-image.css');
$check(str_contains($css, 'object-fit: contain') && str_contains($css, 'border-radius: 9px')
    && !str_contains($css, 'object-fit: cover') && !str_contains($css, 'border-radius: 50%'),
    'product-image.css: rounded square with object-fit contain (no cropping, never circular like avatars)');
foreach (['28px', '32px', '40px', '48px', '64px', '96px', '180px'] as $px) {
    $check(str_contains($css, $px), 'product-image.css defines size ' . $px);
}
foreach ($keys as $k) {
    $check(str_contains($css, '/assets/images/placeholders/products/' . $k . '.svg'), 'product-image.css maps fallback ' . $k);
}
$layout = (string) file_get_contents(BASE_PATH . '/app/Views/layouts/app.php');
$check(str_contains($layout, "asset('css/product-image.css')") && str_contains($layout, "asset('css/avatar.css')"), 'layout loads both the avatar and the separate product image stylesheets');

// ---------- B. PHP placeholder resolution + validation + component rendering ----------
$cases = [
    ['laptop', 'Laptops', 'Lenovo ThinkPad E14', ''],
    ['printer', 'Printers', 'Epson EcoTank L3250', 'Ink tank'],
    ['ink', 'Ink & Toner', 'Epson 003 Black Ink', ''],
    ['toner', 'Ink & Toner', 'HP 85A Toner', ''],
    ['router', 'Network Devices', 'TP-Link Archer AX23', 'Wi-Fi router'],
    ['network-switch', 'Network Devices', 'Cisco Business CBS250-24T', 'Managed switch'],
    ['access-point', 'Network Devices', 'Ubiquiti UniFi 6 Lite', 'Access point'],
    ['paper', 'Paper', 'A4 Bond Paper 80gsm', ''],
    ['cable', 'Cables', 'HDMI Cable 1.8m', ''],
    ['cleaning-supply', 'Cleaning Supplies', 'Microfiber Cleaning Cloth', ''],
    ['usb-drive', 'Storage Media', 'USB Flash Drive 32GB', ''],
    ['desktop', 'Desktop Computers', 'Dell OptiPlex 3000', ''],
    ['monitor', 'Monitors', 'LG 24MK430H Monitor', ''],
    ['mouse', 'Mice', 'Logitech M185 Wireless Mouse', ''],
    ['keyboard', 'Keyboards', 'Logitech K120 Keyboard', ''],
    ['generic-product', '', 'Mystery Item', ''],
];
$keyBad = 0;
foreach ($cases as [$want, $cat, $name, $type]) {
    if (product_placeholder_key($cat, $name, $type) !== $want) {
        $keyBad++;
        echo "     mismatch: $name => " . product_placeholder_key($cat, $name, $type) . " (want $want)" . PHP_EOL;
    }
}
$check($keyBad === 0, 'placeholder key resolves all 16 product kinds (category first, then name/spec hints)');
foreach ([null, '', '   ', 'null', 'undefined', '/null', '/undefined', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'http://example.test/a.jpg', '//evil.test/a.jpg', '/assets/../secret.png'] as $bad) {
    $check(!image_url_is_valid($bad), 'invalid product image URL rejected: ' . json_encode($bad));
}
$check(image_url_is_valid('https://example.test/a.jpg') && image_url_is_valid('/assets/images/placeholders/products/laptop.svg'), 'valid HTTPS and local absolute URLs accepted');
$check(avatar_url_is_valid('https://example.test/avatar.jpg') && !image_url_is_valid('https://example.test/' . str_repeat('a', 1000) . '.jpg'), 'shared validator keeps avatar limit while product URLs allow up to 1000 chars');

$html = product_image_html('https://example.test/a.jpg', 'Lenovo ThinkPad E14', 'Laptops', 'md', 'extra', true);
$check(str_contains($html, 'product-image--md product-image--laptop product-image--photo extra') && str_contains($html, 'product-image--photo')
    && str_contains($html, 'role="img" aria-label="Lenovo ThinkPad E14 product image"') && str_contains($html, 'width="40" height="40"')
    && str_contains($html, 'loading="eager"') && str_contains($html, 'decoding="async"') && str_contains($html, 'referrerpolicy="no-referrer"')
    && str_contains($html, 'onerror='), 'renderProductImage outputs accessible image with size, lazy/eager loading, async decoding and error fallback');
$fallback = product_image_html(null, 'Dell OptiPlex 3000', 'Desktop Computers', 'detail');
$check(str_contains($fallback, 'product-image--detail product-image--desktop') && !str_contains($fallback, '<img')
    && !str_contains($fallback, '/null') && !str_contains($fallback, '/undefined'), 'missing URL renders local category illustration only (no broken image, no /undefined request)');
$dummy = product_image_html('/undefined', 'Mystery Item', '', 'xxl');
$check(str_contains($dummy, 'product-image--md product-image--generic-product') && !str_contains($dummy, '<img'), 'invalid URL + unknown size falls back to md and the generic product illustration');
$check(str_contains(renderProductImage(null, '', '', 'md'), 'aria-hidden="true"'), 'decorative use (no name) is hidden from assistive technology');

// ---------- C. JS component parity ----------
$js = (string) file_get_contents(BASE_PATH . '/public/assets/js/core/productImage.js');
$jsCore = (string) file_get_contents(BASE_PATH . '/public/assets/js/core/image.js');
$avatarJs = (string) file_get_contents(BASE_PATH . '/public/assets/js/core/avatar.js');
$check(str_contains($jsCore, 'export function isValidImageUrl') && str_contains($avatarJs, 'isValidImageUrl(value, 600)'), 'avatar.js delegates to the shared JS image validator');
$check(str_contains($js, "PRODUCT_SIZES = { xs: 28, sm: 32, md: 40, lg: 48, xl: 64, '2xl': 96, detail: 180 }")
    && str_contains($js, "loading: eager ? 'eager' : 'lazy'") && str_contains($js, "decoding: 'async'")
    && str_contains($js, "addEventListener('error'") && str_contains($js, 'product-image--fallback'),
    'productImage.js: sizes, lazy loading, async decoding and failed-image fallback match the PHP component');
$check(str_contains($js, "return 'generic-product'") && str_contains($css, '.product-image__img[hidden]'), 'JS fallback never breaks the layout; hidden failed images are enforced by CSS');

// ---------- D. Repository + seeder rules on SQLite ----------
$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$pdo->exec('CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT, tracking TEXT, is_active INTEGER DEFAULT 1)');
$pdo->exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT, brand TEXT, model_number TEXT, category_id TEXT, tracking TEXT, unit TEXT, unit_cost REAL DEFAULT 0, warranty_months INTEGER DEFAULT 0, min_stock INTEGER DEFAULT 0, specs TEXT, data_bearing INTEGER DEFAULT 0, is_active INTEGER DEFAULT 1, image_url TEXT)');
$pdo->exec('CREATE TABLE assets (id TEXT PRIMARY KEY, product_id TEXT, status TEXT)');
$pdo->exec('CREATE TABLE supply_balances (product_id TEXT, qty INTEGER)');
$pdo->exec('CREATE TABLE stock_movements (id TEXT PRIMARY KEY, product_id TEXT)');
$pdo->exec("INSERT INTO categories VALUES ('CAT-01','Laptops','individual',1),('CAT-08','Ink & Toner','quantity',1)");
$pdo->exec("INSERT INTO products (id,name,brand,model_number,category_id,tracking,unit,is_active,image_url) VALUES
    ('PRD-002','Lenovo ThinkPad E14','Lenovo','E14','CAT-01','individual','Unit',1,NULL),
    ('PRD-024','HP 85A Toner','HP','85A','CAT-08','quantity','Cartridge',1,NULL),
    ('PRD-999','Custom Laptop','Lenovo','E14','CAT-01','individual','Unit',1,NULL)");
$repo = new PdoProductRepository($pdo);
$rows = $repo->rows();
$byId = array_column($rows, null, 'id');
$check(count($rows) === 3 && array_key_exists('imageUrl', $byId['PRD-002']), 'PdoProductRepository rows expose imageUrl');
$snapshot = $repo->snapshot();
$check(count($snapshot) === 3 && array_key_exists('imageUrl', $snapshot[0]), 'reference snapshot exposes imageUrl for the demo/browser store');

$tmpEnv = tempnam(sys_get_temp_dir(), 'itams-env-');
file_put_contents($tmpEnv, "APP_ENV=local\n");
$env = Env::load($tmpEnv);
$seeder = new ProductImageSeeder($pdo, $env);
ob_start();
$first = $seeder->run();
$out1 = ob_get_clean();
$images1 = $pdo->query("SELECT id, image_url FROM products WHERE image_url IS NOT NULL AND TRIM(image_url) <> '' ORDER BY id")->fetchAll(PDO::FETCH_KEY_PAIR);
$check($first['product_images'] === 2 && array_keys($images1) === ['PRD-002', 'PRD-024'], 'seeder fills the two eligible demo products that have a supplied photograph');
$check(str_contains((string) $images1['PRD-002'], 'galaxus') || str_contains((string) $images1['PRD-002'], '.jpg') || str_contains((string) $images1['PRD-002'], '.jpeg'), 'matched product gets the supplied ThinkPad photograph URL');
$check(!isset($images1['PRD-999']), 'non-seeded product is skipped (no image invented)');

// Custom image must survive a re-run.
$pdo->exec("UPDATE products SET image_url = 'https://example.test/custom.jpg' WHERE id = 'PRD-002'");
ob_start();
$second = $seeder->run();
$out2 = ob_get_clean();
$images2 = $pdo->query("SELECT id, image_url FROM products WHERE image_url IS NOT NULL AND TRIM(image_url) <> '' ORDER BY id")->fetchAll(PDO::FETCH_KEY_PAIR);
$check($second['product_images'] === 0 && $images2['PRD-002'] === 'https://example.test/custom.jpg' && $images2['PRD-024'] === $images1['PRD-024'],
    'seeder is idempotent and never overwrites an existing image_url');
$check(str_contains($out2, 'Existing images preserved: 2'), 'seeder summary reports preserved images');
$check((int) $pdo->query('SELECT COUNT(*) FROM products')->fetchColumn() === 3, 'seeder never creates or deletes products');

$prodEnv = tempnam(sys_get_temp_dir(), 'itams-env-');
file_put_contents($prodEnv, "APP_ENV=production\n");
$refused = false;
try { (new ProductImageSeeder($pdo, Env::load($prodEnv)))->run(); } catch (RuntimeException $e) { $refused = true; }
$check($refused, 'seeder refuses to run while APP_ENV=production');

echo $fail === 0 ? 'ALL PRODUCT IMAGE CHECKS PASSED' . PHP_EOL : ($fail . ' PRODUCT IMAGE CHECK(S) FAILED' . PHP_EOL);
exit($fail === 0 ? 0 : 1);
