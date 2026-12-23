<section class="panel empty-state empty-state--error">
    <?= image_tag('errors/error-404.webp', '', 960, 720, 'empty-state__art empty-state__art--lg', true) ?>
    <h1 class="empty-state__title">Page not found</h1>
    <p class="empty-state__text">The page you're looking for may have moved or no longer exists.</p>
    <a class="btn btn-primary" href="<?= e($home ?? '/login') ?>"><?= Auth::check() ? 'Back to my dashboard' : 'Go to sign in' ?></a>
</section>
