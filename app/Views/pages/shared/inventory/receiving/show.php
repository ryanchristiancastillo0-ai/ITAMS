<?php /** Receipt detail. Summary and tab contents are filled by public/assets/js/pages/shared/inventory/receipt-details.js. */
View::component('detail-frame', ['key' => 'receipt', 'tabs' => ['overview' => 'Overview', 'items' => 'Items', 'units' => 'Inspected units']]);
