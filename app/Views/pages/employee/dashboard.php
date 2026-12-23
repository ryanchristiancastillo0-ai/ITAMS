<?php
/** Employee dashboard: only the signed-in person's own equipment, requests and tasks. Data is filled by public/assets/js/pages/employee/dashboard.js. */
?>
<section class="panel panel-body" data-slot="greeting">
    <h2 class="panel__title"></h2>
    <p class="page-note"></p>
</section>
<?php View::component('cards/kpi-strip', ['cards' => [
    'assigned' => ['Equipment assigned', 'box'],
    'pending' => ['Pending requests', 'clock'],
    'upcoming' => ['Due soon', 'returns'],
]]); ?>
<div class="quick-actions">
    <a class="btn btn-primary" href="/employee/my-requests/create"><?= icon('plus', 16) ?>Request equipment</a>
    <a class="btn btn-light" href="/employee/return-requests">Request a return</a>
    <a class="btn btn-light" href="/employee/report-issue">Report an issue</a>
</div>
<div class="dash-grid">
    <div class="dash-col">
        <?php View::component('cards/panel', ['title' => 'Things to do', 'slot' => 'tasks']); ?>
        <?php View::component('cards/panel', ['title' => 'My requests', 'slot' => 'requests']); ?>
    </div>
    <div class="dash-col">
        <?php View::component('cards/panel', ['title' => 'Recent activity', 'slot' => 'activity']); ?>
    </div>
</div>
