<?php /** My profile: the signed-in person's own record. Filled by public/assets/js/pages/shared/account/profile.js. */ ?>
<div class="asset-head panel" data-slot="summary"></div>
<div class="detail-grid">
    <?php View::component('cards/panel', ['title' => 'Personal', 'slot' => 'personal']); ?>
    <?php View::component('cards/panel', ['title' => 'Account', 'slot' => 'account']); ?>
</div>
