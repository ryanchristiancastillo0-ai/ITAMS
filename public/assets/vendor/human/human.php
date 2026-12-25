<?php
declare(strict_types=1);

// Send the two local pieces of the Human 3.3.6 browser bundle as one script.
// There are no dynamic filenames, external requests or session dependencies.
$parts = [__DIR__ . '/human.1.part' => 800000, __DIR__ . '/human.2.part' => 783774];
header('Content-Type: application/javascript; charset=utf-8');
header('X-Content-Type-Options: nosniff');
foreach ($parts as $path => $bytes) {
    if (!is_file($path) || !is_readable($path) || filesize($path) !== $bytes) {
        http_response_code(500);
        header('Cache-Control: no-store');
        exit('/* Missing or incomplete Human.js file. Copy both .part files in binary mode. */');
    }
}
header('Cache-Control: public, max-age=86400');
foreach ($parts as $path => $bytes) {
    readfile($path);
}
