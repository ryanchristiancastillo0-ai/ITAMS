<?php /** My Clearance: read-only progress. Filled by public/assets/js/pages/employee/my-clearance.js. */ ?>
<div class="asset-head panel" data-slot="summary"></div>
<div class="detail-grid" data-slot="grid">
    <?php View::component('cards/panel', ['title' => 'Progress', 'slot' => 'progress']); ?>
    <?php View::component('cards/panel', ['title' => 'Equipment to return', 'slot' => 'equipment']); ?>
</div>
<?php View::component('cards/panel', ['title' => 'Details', 'slot' => 'details']); ?>
