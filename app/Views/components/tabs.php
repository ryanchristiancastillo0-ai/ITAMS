<?php
/**
 * Accessible tab list and panels (same markup and behaviour as tabs() in public/assets/js/core/tabs.js, wired by hydrateTabs()).
 * JavaScript fills each panel; see fillTabs() in public/assets/js/pages/shared/components/ui-parts.js.
 *
 * @var string $key Unique id prefix for the tab ids
 * @var array<string,string> $tabs tab id => label, in display order; the first one is shown by default
 */
$first = array_key_first($tabs);
?>
<div class="tabs">
    <div class="tabs__list" role="tablist">
        <?php foreach ($tabs as $id => $label): ?>
        <button type="button" class="tabs__tab" role="tab" id="tabs-<?= e($key) ?>-t-<?= e($id) ?>" aria-controls="tabs-<?= e($key) ?>-p-<?= e($id) ?>" aria-selected="<?= $id === $first ? 'true' : 'false' ?>" tabindex="<?= $id === $first ? '0' : '-1' ?>" data-tab="<?= e($id) ?>"><?= e($label) ?></button>
        <?php endforeach; ?>
    </div>
    <?php foreach ($tabs as $id => $label): ?>
    <div class="tabs__panel" role="tabpanel" id="tabs-<?= e($key) ?>-p-<?= e($id) ?>" aria-labelledby="tabs-<?= e($key) ?>-t-<?= e($id) ?>" tabindex="0"<?= $id === $first ? '' : ' hidden' ?> data-tab-panel="<?= e($id) ?>"></div>
    <?php endforeach; ?>
</div>
