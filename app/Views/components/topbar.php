<?php
$user = Auth::user();
$role = Auth::role();
$prefix = '/' . Auth::prefix();
$placeholder = match ($role) {
    'employee' => 'Search my assets, requests…',
    'it_staff' => 'Search assets, requests, employees…',
    default => 'Search assets, employees, transactions…',
};
?>
<header class="topbar">
    <div class="topbar__left">
        <button class="icon-btn topbar__menu" type="button" data-sidebar-open aria-label="Open navigation"><?= icon('menu', 20) ?></button>

        <div class="gsearch" data-search>
            <?= icon('search', 16, 'gsearch__icon') ?>
            <label class="visually-hidden" for="global-search"><?= e($placeholder) ?></label>
            <input id="global-search" class="gsearch__input" type="search" role="combobox" autocomplete="off" spellcheck="false"
                   aria-expanded="false" aria-controls="search-panel" aria-autocomplete="list"
                   placeholder="<?= e($placeholder) ?>">
            <button class="gsearch__clear" type="button" data-search-clear aria-label="Clear search" hidden><?= icon('x', 14) ?></button>
            <div class="gsearch__panel" id="search-panel" role="listbox" aria-label="Search results" hidden></div>
        </div>
    </div>

    <div class="topbar__right">
        <div class="dropdown">
            <button class="icon-btn" type="button" data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false" aria-label="Notifications">
                <?= icon('bell', 20) ?>
                <span class="icon-btn__dot" data-notif-dot hidden></span>
            </button>
            <div class="dropdown-menu dropdown-menu-end dropdown-menu--panel">
                <div class="panel-head">
                    <span class="panel-head__title"><?= icon('bell', 16) ?> Notifications</span>
                    <button class="link-btn" type="button" data-notif-read-all>Mark all as read</button>
                </div>
                <ul class="notif-list" data-notif-list aria-live="polite"><li class="notif notif--skeleton sk-delay" aria-hidden="true"><span class="sk sk--circle sk-sq-40"></span><span class="sk-stack" style="flex:1"><span class="sk sk--text-lg sk-w-70"></span><span class="sk sk--text sk-w-80"></span><span class="sk sk--text sk-w-30"></span></span></li><li class="notif notif--skeleton sk-delay" aria-hidden="true"><span class="sk sk--circle sk-sq-40"></span><span class="sk-stack" style="flex:1"><span class="sk sk--text-lg sk-w-70"></span><span class="sk sk--text sk-w-80"></span><span class="sk sk--text sk-w-30"></span></span></li><li class="notif notif--skeleton sk-delay" aria-hidden="true"><span class="sk sk--circle sk-sq-40"></span><span class="sk-stack" style="flex:1"><span class="sk sk--text-lg sk-w-70"></span><span class="sk sk--text sk-w-80"></span><span class="sk sk--text sk-w-30"></span></span></li></ul>
                <div class="panel-foot"><a class="link-btn panel-foot__link" href="<?= e($prefix) ?>/notifications">View all notifications <?= icon('arrow-right', 14) ?></a></div>
            </div>
        </div>

        <span class="topbar__sep" aria-hidden="true"></span>

        <div class="dropdown">
            <button class="acct" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Account menu">
                <?= renderAvatar($user['avatarUrl'] ?? null, $user['name'] ?? '', 'md', '', true) ?>
                <span class="acct__text">
                    <span class="acct__name"><?= e($user['name']) ?></span>
                    <span class="acct__role"><?= e(Auth::roleLabel()) ?></span>
                </span>
                <?= icon('chevron-down', 16, 'acct__chevron') ?>
            </button>
            <ul class="dropdown-menu dropdown-menu-end">
                <li><a class="dropdown-item d-flex align-items-center gap-2" href="<?= e($prefix) ?>/profile"><?= icon('user', 16) ?><span>My profile</span></a></li>
                <li><a class="dropdown-item d-flex align-items-center gap-2" href="<?= e($prefix) ?>/notifications"><?= icon('bell', 16) ?><span>Notifications</span></a></li>
                <li><a class="dropdown-item d-flex align-items-center gap-2" href="<?= e($prefix) ?>/settings"><?= icon('settings', 16) ?><span>Settings</span></a></li>
                <li><hr class="dropdown-divider"></li>
                <li>
                    <form method="post" action="/logout" class="m-0" data-confirm="Sign out?" data-confirm-message="You will need to sign in again to continue. Any unsaved changes on this page will be lost." data-confirm-label="Sign out" data-confirm-icon="box-arrow-right" data-confirm-tone="danger">
                        <?= csrf_field() ?>
                        <button class="dropdown-item d-flex align-items-center gap-2" type="submit"><?= icon('logout', 16) ?><span>Sign out</span></button>
                    </form>
                </li>
            </ul>
        </div>
    </div>
</header>
