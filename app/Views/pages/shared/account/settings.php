<?php
/**
 * Settings: a local section menu plus one content area per section.
 * Each section's heading is rendered here (so it is visible while its content loads); its body is filled by
 * public/assets/js/pages/shared/account/settings.js the first time the section is opened.
 * Organization settings exist only for roles holding settings.system; the capability is checked here and again by the data service.
 */
$sections = [
    ['account', 'Account Information', 'Manage your personal information and account details.', 'settings.own'],
    ['appearance', 'Appearance', 'Customize how ITAMS looks on your device.', 'settings.own'],
    ['install', 'Install App', 'Install ITAMS as an app on this device.', 'settings.own'],
    ['notifications', 'Notifications', 'Choose which kinds of notifications you receive.', 'settings.own'],
    ['security', 'Password & Security', 'Keep your account secure.', 'settings.own'],
    ['organization', 'Organization Settings', 'Defaults used across the organization.', 'settings.system'],
];
$sections = array_values(array_filter($sections, static fn (array $s): bool => Auth::can($s[3])));
?>
<div class="settings" data-settings>
    <nav class="settings-nav" aria-label="Settings sections">
        <?php foreach ($sections as [$id, $label]): ?>
            <a href="#<?= e($id) ?>" data-nav="<?= e($id) ?>"><?= e($label) ?></a>
        <?php endforeach; ?>
    </nav>
    <div class="settings-select">
        <label class="visually-hidden" for="settings-select">Settings section</label>
        <select id="settings-select" class="form-select">
            <?php foreach ($sections as [$id, $label]): ?>
                <option value="<?= e($id) ?>"><?= e($label) ?></option>
            <?php endforeach; ?>
        </select>
    </div>
    <div class="settings-main">
        <?php foreach ($sections as [$id, $label, $description]): ?>
            <section class="settings-section" data-section="<?= e($id) ?>" aria-labelledby="st-<?= e($id) ?>" hidden>
                <header class="settings-section__head">
                    <div>
                        <h2 class="settings-section__title" id="st-<?= e($id) ?>"><?= e($label) ?></h2>
                        <p class="settings-section__desc"><?= e($description) ?></p>
                    </div>
                    <div class="settings-section__actions" data-actions></div>
                </header>
                <div class="settings-section__body" data-body></div>
            </section>
        <?php endforeach; ?>
    </div>
</div>
