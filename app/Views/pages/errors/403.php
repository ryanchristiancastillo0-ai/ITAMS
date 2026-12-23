<section class="panel empty-state empty-state--error">
    <?= image_tag('errors/access-denied.webp', '', 960, 720, 'empty-state__art empty-state__art--lg', true) ?>
    <h1 class="empty-state__title">Access restricted</h1>
    <p class="empty-state__text">You don't have permission to access this page.</p>
    <a class="btn btn-primary" href="<?= e($home ?? '/login') ?>">Return to my dashboard</a>
</section>
