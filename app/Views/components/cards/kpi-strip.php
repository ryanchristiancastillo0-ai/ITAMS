<?php
/**
 * Summary cards at the top of a dashboard. Labels and icons are fixed here; JavaScript fills each card's value,
 * caption and tone with fillKpis() (public/assets/js/pages/shared/components/ui-parts.js).
 *
 * @var array<string,array{0:string,1:string}> $cards card key => [label, icon name]
 */
?>
<section class="kpis" aria-label="Summary">
    <?php foreach ($cards as $key => [$label, $iconName]): ?>
    <div class="panel kpi" data-kpi="<?= e($key) ?>">
        <div class="kpi__top"><span class="kpi__label"><?= e($label) ?></span><?= icon($iconName, 16) ?></div>
        <div class="kpi__value"></div><div class="kpi__sub"></div>
    </div>
    <?php endforeach; ?>
</section>
