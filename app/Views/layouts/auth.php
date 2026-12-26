<?php
/** @var string $title @var string $content */
$visual = 'auth/login-visual.jpeg';
$visualUrl = image_url($visual);
?><!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="theme-color" content="#2563d9" id="itams-theme-color">
    <?= theme_boot() ?>
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="description" content="Track, assign, maintain, and audit IT assets across the organization.">
    <meta name="itams-build" content="<?= e(asset_build_version()) ?>">
    <meta name="application-name" content="ITAMS">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="ITAMS">
    <meta name="apple-mobile-web-app-status-bar-style" content="default">
    <title><?= e($title) ?> · ITAMS</title>
    <link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">
    <link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/apple-touch-icon-180.png">
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%232563d9'/%3E%3Cpath d='M16 7l7 4v10l-7 4-7-4V11z M16 16l7-5 M16 16v9 M16 16l-7-5' fill='none' stroke='%23fff' stroke-width='1.6' stroke-linejoin='round' stroke-linecap='round'/%3E%3C/svg%3E">
    <link rel="preload" href="<?= asset('fonts/dm-sans/DMSans-latin.woff2') ?>" as="font" type="font/woff2" crossorigin>
    <?php if ($visualUrl): ?><link rel="preload" href="<?= e($visualUrl) ?>" as="image" type="image/webp" media="(min-width: 900px)"><?php endif; ?>
    <link rel="stylesheet" href="<?= asset('vendor/bootstrap/css/bootstrap.min.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/fonts.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/tokens.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/components.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/auth.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/pwa.css') ?>">
    <?= asset_import_map_tag() ?>
</head>
<body class="auth-body">
<main class="auth-page" id="main">
    <section class="auth-container" aria-label="ITAMS sign in">
        <div class="auth-visual<?= $visualUrl ? '' : ' auth-visual--empty' ?>" aria-hidden="true"<?= $visualUrl ? ' style="--auth-visual-image: url(\'' . e($visualUrl) . '\')"' : '' ?>></div>
        <div class="auth-panel">
            <div class="auth-panel__inner">
                <a class="auth-brand" href="/login" aria-label="ITAMS home">
                    <span class="auth-brand__logo"><?= icon('cube', 18) ?></span>
                    <span class="auth-brand__name">ITAMS</span>
                </a>
                <div class="auth-content">
                    <?= $content ?>
                </div>
            </div>
        </div>
    </section>
</main>
<script src="<?= asset('js/auth.js') ?>" defer></script>
<script type="module" src="<?= asset('js/pwa-auth.js') ?>"></script>
</body>
</html>
