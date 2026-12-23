<section class="panel empty-state empty-state--error">
    <h1 class="empty-state__title">Something went wrong</h1>
    <p class="empty-state__text">This page could not be displayed. Please try again, or contact IT support if the problem continues.</p>
    <a class="btn btn-primary" href="<?= e($home ?? '/login') ?>"><?= Auth::check() ? 'Back to my dashboard' : 'Go to sign in' ?></a>
</section>
