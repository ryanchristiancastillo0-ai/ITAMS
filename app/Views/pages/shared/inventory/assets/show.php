<?php /** Asset detail. Summary and tab contents are filled by public/assets/js/pages/shared/inventory/asset-details.js. */
View::component('detail-frame', ['key' => 'asset', 'tabs' => ['overview' => 'Overview', 'assignments' => 'Assignment history', 'movements' => 'Movement history', 'maintenance' => 'Maintenance history']]);
