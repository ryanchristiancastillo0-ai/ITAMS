<?php
declare(strict_types=1);

/**
 * Minimal PSR-4 autoloader (no Composer). Namespaces map to folders; the longest matching prefix wins.
 * Adding a new layer means adding one line to $map. The older, non-namespaced classes keep their manual requires.
 */
spl_autoload_register(static function (string $class): void {
    $root = dirname(__DIR__);
    $map = [
        'Itams\\Database\\Seeders\\' => $root . '/database/seeders/',
        'Itams\\Database\\' => $root . '/database/src/',
        'Itams\\' => $root . '/app/',
    ];
    $best = null;
    foreach ($map as $prefix => $dir) {
        if (str_starts_with($class, $prefix) && ($best === null || strlen($prefix) > strlen($best))) {
            $best = $prefix;
        }
    }
    if ($best === null) {
        return;
    }
    $file = $map[$best] . str_replace('\\', '/', substr($class, strlen($best))) . '.php';
    if (is_file($file)) {
        require $file;
    }
});
