<?php
/**
 * Page-level loading placeholder shown while a page module fetches its data (replaced by the page when it is ready).
 * The shapes follow the real layouts: kpi strip, toolbar + table, dashboard panels, detail panels, settings form.
 * Decorative only (aria-hidden); the surrounding .loading-state carries the accessible "Loading…" status.
 *
 * @var string $variant list | dashboard | detail | settings
 */
$variant = $variant ?? 'list';
$kpi = static function (): void { ?>
    <div class="sk-panel sk-kpi"><div class="sk-kpi__top"><span class="sk sk--text sk-w-40"></span><span class="sk sk--icon"></span></div><span class="sk sk--heading sk-w-30"></span><span class="sk sk--text sk-w-60"></span></div>
<?php };
$lines = static function (int $n): void {
    for ($i = 0; $i < $n; $i++) { ?>
    <div class="sk-list__item"><span class="sk sk--circle sk-sq-8"></span><span class="sk sk--text sk-w-<?= [70, 55, 80, 60, 45][$i % 5] ?>"></span><span class="sk sk--text sk-w-8 sk-push"></span></div>
<?php }
};
?>
<div class="sk-delay" aria-hidden="true">
<?php if ($variant === 'dashboard'): ?>
    <div class="sk-grid sk-grid--4 mb-3"><?php for ($i = 0; $i < 4; $i++) { $kpi(); } ?></div>
    <div class="sk-grid sk-grid--2">
        <div class="sk-panel"><span class="sk sk--title sk-w-40 mb-3"></span><span class="sk sk--chart"></span></div>
        <div class="sk-panel"><span class="sk sk--title sk-w-40 mb-2"></span><?php $lines(5); ?></div>
    </div>
<?php elseif ($variant === 'detail'): ?>
    <div class="sk-panel mb-3"><div class="sk-row"><span class="sk sk--icon sk-sq-40"></span><div class="sk-stack" style="flex:1"><span class="sk sk--title sk-w-30"></span><span class="sk sk--text sk-w-50"></span></div><span class="sk sk--pill sk-w-8"></span></div></div>
    <div class="sk-grid sk-grid--2">
        <?php for ($p = 0; $p < 2; $p++): ?>
        <div class="sk-panel"><span class="sk sk--title sk-w-40 mb-3"></span>
            <?php for ($i = 0; $i < 5; $i++): ?><div class="sk-row mb-3"><span class="sk sk--text sk-w-30"></span><span class="sk sk--text sk-w-<?= [45, 60, 45, 55, 40][$i] ?>"></span></div><?php endfor; ?>
        </div>
        <?php endfor; ?>
    </div>
<?php elseif ($variant === 'settings'): ?>
    <div class="settings">
        <div class="sk-stack" style="padding-top:8px"><?php for ($i = 0; $i < 5; $i++): ?><span class="sk sk--text-lg sk-w-<?= [80, 70, 75, 65, 80][$i] ?>"></span><?php endfor; ?></div>
        <div>
            <div class="sk-stack" style="padding-bottom:20px;border-bottom:1px solid var(--border-default)"><span class="sk sk--title sk-w-30"></span><span class="sk sk--text sk-w-50"></span></div>
            <?php for ($i = 0; $i < 4; $i++): ?>
            <div class="sk-form-row"><div class="sk-stack"><span class="sk sk--text-lg sk-w-60"></span><span class="sk sk--text sk-w-80"></span></div><span class="sk sk--input sk-max-420"></span></div>
            <?php endfor; ?>
        </div>
    </div>
<?php else: ?>
    <div class="sk-grid sk-grid--4 mb-3"><?php for ($i = 0; $i < 4; $i++) { $kpi(); } ?></div>
    <div class="sk-panel">
        <div class="sk-row mb-3"><span class="sk sk--input sk-w-30"></span><span class="sk sk--input sk-w-12"></span><span class="sk sk--input sk-w-12"></span></div>
        <table class="sk-table">
            <thead><tr>
                <th style="width:44px"><span class="sk sk--check"></span></th>
                <th><span class="sk sk--text sk-w-60"></span></th>
                <th><span class="sk sk--text sk-w-60"></span></th>
                <th class="sk-hide-narrow"><span class="sk sk--text sk-w-50"></span></th>
                <th class="sk-hide-narrow"><span class="sk sk--text sk-w-50"></span></th>
                <th class="sk-hide-narrow"><span class="sk sk--text sk-w-40"></span></th>
                <th style="width:100px"></th>
            </tr></thead>
            <tbody>
            <?php for ($r = 0; $r < 8; $r++): ?>
                <tr>
                    <td><span class="sk sk--check"></span></td>
                    <td><span class="sk sk--text sk-w-70"></span></td>
                    <td><span class="sk sk--text sk-w-<?= [80, 60, 70, 55][$r % 4] ?>"></span></td>
                    <td class="sk-hide-narrow"><span class="sk sk--text sk-w-60"></span></td>
                    <td class="sk-hide-narrow"><span class="sk sk--text sk-w-50"></span></td>
                    <td class="sk-hide-narrow"><span class="sk sk--pill sk-w-70"></span></td>
                    <td><div class="sk-row" style="justify-content:flex-end"><span class="sk sk--icon" style="width:28px;height:28px"></span><span class="sk sk--icon" style="width:28px;height:28px"></span></div></td>
                </tr>
            <?php endfor; ?>
            </tbody>
        </table>
    </div>
<?php endif; ?>
</div>
