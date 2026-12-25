<?php
/**
 * Sidebar definition for all three portals. hrefs are portal-relative: the sidebar prefixes them with the
 * signed-in role's portal (/admin, /it-staff or /employee). An item or child shows only when the role holds `cap`.
 * `as` overrides the label per role. `badge` references a live counter filled in by the browser (see core/shell.js).
 */
return [
    'main' => [
        ['label' => 'Dashboard', 'icon' => 'dashboard', 'href' => '/dashboard', 'cap' => ['dashboard.admin.view', 'dashboard.staff.view', 'dashboard.employee.view']],

        // Employee self-service
        ['label' => 'My Assets', 'icon' => 'laptop', 'href' => '/my-assets', 'cap' => 'assignments.view.own'],
        ['label' => 'My Requests', 'icon' => 'requests', 'href' => '/my-requests', 'cap' => 'requests.create'],
        ['label' => 'Return Requests', 'icon' => 'returns', 'href' => '/return-requests', 'cap' => 'returns.request.own'],
        ['label' => 'Report an Issue', 'icon' => 'alert', 'href' => '/report-issue', 'cap' => 'incidents.report.own'],
        ['label' => 'My Clearance', 'icon' => 'shield', 'href' => '/my-clearance', 'cap' => 'clearance.view.own'],
        ['label' => 'Notifications', 'icon' => 'bell', 'href' => '/notifications', 'cap' => 'notifications.view', 'roles' => ['employee'], 'badge' => 'notifications'],
        ['label' => 'My Profile', 'icon' => 'user', 'href' => '/profile', 'cap' => 'profile.manage.own', 'roles' => ['employee']],

        // Admin and IT Staff
        ['label' => 'Inventory', 'icon' => 'box', 'cap' => 'inventory.view', 'children' => [
            ['label' => 'All Inventory', 'href' => '/inventory', 'exact' => true, 'cap' => 'inventory.view'],
            ['label' => 'Individual Assets', 'href' => '/inventory/assets', 'cap' => 'inventory.view'],
            ['label' => 'Consumable Supplies', 'href' => '/inventory/supplies', 'cap' => 'inventory.view'],
            ['label' => 'Receiving', 'href' => '/inventory/receiving', 'cap' => 'inventory.receive'],
            ['label' => 'Stock Movements', 'href' => '/inventory/movements', 'cap' => 'inventory.view'],
            ['label' => 'Physical Count', 'href' => '/inventory/count', 'cap' => 'inventory.adjust.propose'],
        ]],
        ['label' => 'Product Catalog', 'icon' => 'catalog', 'cap' => 'inventory.view', 'children' => [
            ['label' => 'Product Models', 'href' => '/catalog/models', 'cap' => 'inventory.view'],
            ['label' => 'Categories', 'href' => '/catalog/categories', 'cap' => 'inventory.view'],
            ['label' => 'Suppliers', 'href' => '/catalog/suppliers', 'cap' => 'inventory.view'],
        ]],
        ['label' => 'Operations', 'icon' => 'transfers', 'cap' => 'requests.review', 'children' => [
            ['label' => 'Requests', 'href' => '/requests', 'cap' => 'requests.review', 'badge' => 'requests'],
            ['label' => 'Assignments', 'href' => '/assignments', 'cap' => 'assignments.create'],
            ['label' => 'Supply Issuance', 'href' => '/issuance', 'cap' => 'assignments.create'],
            ['label' => 'Transfers', 'href' => '/transfers', 'cap' => 'assignments.transfer'],
            ['label' => 'Returns', 'href' => '/returns', 'cap' => 'returns.process', 'badge' => 'returns'],
        ]],
        ['label' => 'Maintenance', 'icon' => 'wrench', 'cap' => 'incidents.manage', 'children' => [
            ['label' => 'Incidents', 'href' => '/maintenance/incidents', 'cap' => 'incidents.manage', 'badge' => 'incidents'],
            ['label' => 'Repairs', 'href' => '/maintenance/repairs', 'cap' => 'repairs.manage'],
            ['label' => 'Warranty', 'href' => '/maintenance/warranty', 'cap' => 'repairs.manage'],
            ['label' => 'Asset Retirement', 'as' => ['it_staff' => 'Retirement Proposals'], 'href' => '/maintenance/retirement', 'cap' => 'retirement.propose'],
        ]],
        ['label' => 'Organization', 'icon' => 'building', 'cap' => 'employees.manage', 'children' => [
            ['label' => 'Employees', 'href' => '/organization/employees', 'cap' => 'employees.manage'],
            ['label' => 'Departments', 'href' => '/organization/departments', 'cap' => 'departments.manage'],
            ['label' => 'Locations', 'href' => '/organization/locations', 'cap' => 'locations.manage'],
            ['label' => 'IT Clearance', 'href' => '/organization/clearance', 'cap' => 'clearance.approve'],
        ]],
        ['label' => 'Directory', 'icon' => 'building', 'cap' => 'employees.directory.view', 'roles' => ['it_staff'], 'children' => [
            ['label' => 'Employee Directory', 'href' => '/organization/employees', 'cap' => 'employees.directory.view'],
            ['label' => 'Clearance Verification', 'href' => '/organization/clearance', 'cap' => 'clearance.verify'],
        ]],
        ['label' => 'Reports', 'as' => ['it_staff' => 'Operational Reports'], 'icon' => 'report', 'href' => '/reports', 'cap' => 'reports.operational'],
        ['label' => 'Analytics', 'icon' => 'chart', 'href' => '/analytics', 'cap' => 'reports.operational'],
        ['label' => 'Administration', 'icon' => 'users', 'cap' => 'users.manage', 'children' => [
            ['label' => 'User Management', 'href' => '/system/users', 'cap' => 'users.manage'],
            ['label' => 'Audit Logs', 'href' => '/system/audit-logs', 'cap' => 'audit.view'],
        ]],
    ],
    'bottom' => [
        ['label' => 'Settings', 'icon' => 'settings', 'href' => '/settings', 'cap' => 'settings.own'],
    ],
];
