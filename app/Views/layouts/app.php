<?php
/** @var string $title @var string $content @var array $crumbs */
?><!DOCTYPE html>
<html lang="en" data-sidebar="expanded">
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
    <link rel="stylesheet" href="<?= asset('vendor/bootstrap/css/bootstrap.min.css') ?>">
    <link rel="stylesheet" href="<?= asset('vendor/bootstrap-icons/font/bootstrap-icons.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/fonts.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/tokens.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/layout.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/components.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/avatar.css') ?>">
<link rel="stylesheet" href="<?= asset('css/product-image.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/dashboard.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/data.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/actions.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/skeleton.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/settings.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/transactions.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/portal.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/notifications.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/pwa.css') ?>">
    <link rel="stylesheet" href="<?= asset('css/analytics.css') ?>">
    <?= asset_import_map_tag() ?>
    <script>
        // Apply the stored sidebar preference before first paint (avoids layout jump). Default: expanded.
        try { if (localStorage.getItem('itams.sidebar') === 'collapsed') document.documentElement.dataset.sidebar = 'collapsed'; } catch (e) {}
    </script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<?php View::component('sidebar') ?>
<div class="sidebar-backdrop" data-sidebar-backdrop></div>
<div class="workspace">
    <?php View::component('topbar') ?>
    <main id="main" class="main" tabindex="-1">
        <?php if (!empty($page)): ?>
        <div id="page-root" data-page="<?= e($page) ?>" data-args="<?= e(json_encode((object) ($args ?? []))) ?>" data-heading="<?= e($heading) ?>" data-trail="<?= e($trail ?? '') ?>" aria-busy="true">
            <?php View::component('page-header', ['heading' => $heading, 'trail' => $trail ?? '']); ?>
            <div class="loading-state" role="status"><span class="visually-hidden">Loading…</span><?php View::component('skeleton', ['variant' => skeleton_variant((string) $page)]); ?><p class="sk-slow-hint" aria-hidden="true">Still loading — this is taking longer than usual.</p></div>
            <div class="page-body" data-server-rendered hidden>
                <?= $content ?>
            </div>
            <noscript><p class="panel">JavaScript is required to use this page.</p></noscript>
        </div>
        <?php else: ?>
        <?= $content ?>
        <?php endif; ?>
    </main>
</div>
<script src="<?= asset('js/startup-recovery.js') ?>"></script>
<script src="<?= asset('vendor/bootstrap/js/bootstrap.bundle.min.js') ?>"></script>
<script src="<?= asset('js/app.js') ?>"></script>
<script type="application/json" id="itams-ctx"><?= json_encode(['role' => Auth::role(), 'roleLabel' => Auth::roleLabel(), 'prefix' => Auth::prefix(), 'user' => Auth::user(), 'caps' => Auth::caps(), 'csrf' => csrf_token()], JSON_HEX_TAG | JSON_HEX_AMP) ?></script>
<script type="module" src="<?= asset('js/main.js') ?>"></script>
</body>
</html>
