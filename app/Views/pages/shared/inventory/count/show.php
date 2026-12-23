<?php
/**
 * Physical count detail. Summary, the observed-asset form, tabs and the action row are filled by
 * public/assets/js/pages/shared/inventory/count-details.js; the open/closed state of a count decides what is shown.
 */
?>
<div class="asset-head panel" data-slot="summary"></div>
<div class="panel" data-slot="overview"></div>
<section class="panel" data-slot="record" hidden>
    <div class="panel__head"><h2 class="panel__title">Record observed asset</h2><span class="panel__meta"></span></div>
</section>
<div class="panel tabs-panel" data-slot="tabs">
    <?php View::component('tabs', ['key' => 'count', 'tabs' => ['assets' => 'Assets', 'supplies' => 'Supplies', 'review' => 'Discrepancies']]); ?>
</div>
<div class="wizard__row" data-slot="actions" hidden></div>
