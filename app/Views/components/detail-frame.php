<?php
/**
 * Frame of a record detail page: summary strip plus tabs. JavaScript fills the slots (see fillDetail() in
 * public/assets/js/pages/shared/components/ui-parts.js).
 *
 * @var string $key Unique id prefix for the tab ids (e.g. 'return')
 * @var array<string,string> $tabs tab id => label, in display order; the first one is shown by default
 */
?>
<div class="asset-head panel" data-slot="summary"></div>
<div class="panel tabs-panel tx-table" data-slot="tabs">
    <?php View::component('tabs', ['key' => $key, 'tabs' => $tabs]); ?>
</div>
