<?php
/** Warranty: coverage and claims. Summary and tab contents are filled by public/assets/js/pages/shared/maintenance/warranty.js. */
View::component('cards/kpi-strip', ['cards' => [
    'soon' => ['Expiring in 30 days', 'clock'],
    'within90' => ['Expiring in 90 days', 'info'],
    'expired' => ['Out of warranty', 'alert'],
    'claims' => ['Open claims', 'check'],
]]);
?>
<div class="panel tabs-panel tx-table" data-slot="tabs">
    <?php View::component('tabs', ['key' => 'warranty', 'tabs' => ['coverage' => 'Coverage', 'claims' => 'Claims']]); ?>
</div>
