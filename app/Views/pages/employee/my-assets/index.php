<?php /** My Assets: equipment personally assigned to the signed-in employee. Cards and history are filled by public/assets/js/pages/employee/my-assets.js. */ ?>
<div class="equip-grid" data-slot="active" hidden></div>
<section class="panel" data-slot="empty" hidden>
    <?php View::component('empty-state', [
        'title' => 'No equipment assigned',
        'text' => 'Equipment assigned to you appears here. Need something?',
        'actionHref' => '/employee/my-requests/create',
        'actionLabel' => 'Make a request',
    ]); ?>
</section>
<?php View::component('cards/panel', ['title' => 'Previously assigned', 'slot' => 'history', 'hidden' => true]); ?>
