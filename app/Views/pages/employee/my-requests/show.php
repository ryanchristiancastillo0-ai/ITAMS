<?php /** Employee request detail. Panels are filled by public/assets/js/pages/employee/request-details.js. */ ?>
<div class="detail-grid">
    <?php View::component('cards/panel', ['title' => 'Request', 'slot' => 'request']); ?>
    <?php View::component('cards/panel', ['title' => 'Item', 'slot' => 'item']); ?>
</div>
<?php View::component('cards/panel', ['title' => 'Progress', 'slot' => 'progress']); ?>
