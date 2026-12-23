<?php /** Employee detail. Summary, callouts and tab contents are filled by public/assets/js/pages/shared/organization/employee-details.js. */
View::component('detail-frame', ['key' => 'employee', 'tabs' => ['overview' => 'Overview', 'equipment' => 'Equipment', 'history' => 'History', 'clearance' => 'Clearance']]);
