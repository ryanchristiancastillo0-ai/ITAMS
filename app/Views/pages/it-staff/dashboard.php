<?php
/** IT staff dashboard: today's operational work. Data and actions are driven by public/assets/js/pages/it-staff/dashboard.js. */
View::component('cards/kpi-strip', ['cards' => [
    'pendingRequests' => ['Pending requests', 'clock'],
    'awaitingInspection' => ['Awaiting inspection', 'box'],
    'activeRepairs' => ['Active repairs', 'alert'],
    'pendingReturns' => ['Pending returns', 'returns'],
]]);
?>
<div class="quick-actions">
    <button type="button" class="btn btn-primary" data-action="receive"><?= icon('plus', 16) ?>Receive items</button>
    <button type="button" class="btn btn-light" data-action="assign">Assign asset</button>
    <button type="button" class="btn btn-light" data-action="issue">Issue supplies</button>
    <button type="button" class="btn btn-light" data-action="return">Process return</button>
    <button type="button" class="btn btn-light" data-action="incident">Record incident</button>
</div>
<div class="dash-grid">
    <div class="dash-col">
        <?php View::component('cards/panel', ['title' => 'Today’s work queue', 'slot' => 'queue']); ?>
        <?php View::component('cards/panel', ['title' => 'Recent operations', 'slot' => 'recent']); ?>
    </div>
    <div class="dash-col">
        <?php View::component('cards/panel', ['title' => 'Low and out-of-stock supplies', 'slot' => 'supplies']); ?>
        <?php View::component('cards/panel', ['title' => 'Warranties ending soon', 'slot' => 'warranties']); ?>
        <?php View::component('cards/panel', ['title' => 'Equipment on hold', 'slot' => 'onhold', 'hidden' => true]); ?>
    </div>
</div>
