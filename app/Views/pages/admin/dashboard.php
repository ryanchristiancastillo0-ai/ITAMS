<?php
/** Administrator dashboard: organization-wide position, pending decisions and accountability. Data is filled by public/assets/js/pages/admin/dashboard.js. */
View::component('cards/kpi-strip', ['cards' => [
    'active' => ['Total active assets', 'box'],
    'available' => ['Available assets', 'check'],
    'assigned' => ['Assigned assets', 'transfers'],
    'repair' => ['Under repair', 'alert'],
]]);
?>
<div class="dash-grid">
    <div class="dash-col">
        <?php View::component('cards/panel', ['title' => 'Equipment distribution', 'slot' => 'distribution']); ?>
        <?php View::component('cards/panel', ['title' => 'Financial summary', 'slot' => 'finance']); ?>
        <?php View::component('cards/panel', ['title' => 'Recent activity', 'slot' => 'activity']); ?>
    </div>
    <div class="dash-col">
        <?php View::component('cards/panel', ['title' => 'Pending decisions', 'slot' => 'decisions']); ?>
        <?php View::component('cards/panel', ['title' => 'Accountability', 'slot' => 'accountability']); ?>
        <?php View::component('cards/panel', ['title' => 'Inventory status', 'slot' => 'status']); ?>
        <?php View::component('cards/panel', ['title' => 'Consumable stock', 'slot' => 'supplies']); ?>
    </div>
</div>
