<?php
/**
 * Capability => roles that hold it. The only permission definition in the project.
 * The same list (for the signed-in role) is sent to the browser as ctx.caps and enforced again in the JS services.
 * That is a DEMO guardrail. In production every capability here must be enforced by server-side middleware,
 * and every `.own` capability additionally needs a record-ownership check on the server.
 */
$ops = ['admin', 'it_staff'];

return [
    'dashboard.admin.view' => ['admin'],
    'dashboard.staff.view' => ['it_staff'],
    'dashboard.employee.view' => ['employee'],

    'inventory.view' => $ops,
    'inventory.edit' => $ops,
    'inventory.archive' => ['admin'],
    'inventory.receive' => $ops,
    'inventory.adjust.propose' => $ops,
    'inventory.adjust.approve' => ['admin'],
    'products.manage' => $ops,
    'suppliers.manage' => $ops,

    'requests.create' => ['employee'],
    'requests.review' => $ops,
    'requests.approve' => $ops,
    'requests.cancel.own' => ['employee'],

    'assignments.create' => $ops,
    'assignments.transfer' => $ops,
    'assignments.view.own' => ['employee'],
    'assignments.acknowledge.own' => ['employee'],

    'returns.request.own' => ['employee'],
    'returns.process' => $ops,

    'incidents.report.own' => ['employee'],
    'incidents.manage' => $ops,
    'repairs.manage' => $ops,

    'retirement.propose' => $ops,
    'retirement.approve' => ['admin'],

    'clearance.initiate' => ['admin'],
    'clearance.verify' => $ops,
    'clearance.approve' => ['admin'],
    'clearance.view.own' => ['employee'],

    'reports.operational' => $ops,
    'reports.administrative' => ['admin'],
    'finance.view' => ['admin'],

    'employees.directory.view' => $ops,
    'employees.manage' => ['admin'],
    'departments.manage' => ['admin'],
    'locations.manage' => ['admin'],
    'users.manage' => ['admin'],
    'audit.view' => ['admin'],

    'notifications.view' => ['admin', 'it_staff', 'employee'],
    'profile.manage.own' => ['admin', 'it_staff', 'employee'],
    'settings.own' => ['admin', 'it_staff', 'employee'],
    'settings.system' => ['admin'],
];
