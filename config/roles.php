<?php
/**
 * Single source of truth for roles and the demo identities.
 * Role ids are used everywhere (PHP session, JS ctx, store). `prefix` is the URL segment of the portal.
 * DEMO ONLY: the identities below are fictional and are selected on the login page; they are not credentials.
 */
return [
    'admin' => [
        'label' => 'Administrator', 'prefix' => 'admin', 'home' => '/admin/dashboard',
        'demo' => ['id' => 'EMP-000001', 'name' => 'Adrian Mendoza', 'initials' => 'AM', 'email' => 'adrian.mendoza@example.com'],
        'tagline' => 'Management, oversight and approvals',
    ],
    'it_staff' => [
        'label' => 'IT Staff', 'prefix' => 'it-staff', 'home' => '/it-staff/dashboard',
        'demo' => ['id' => 'EMP-000002', 'name' => 'Joshua Garcia', 'initials' => 'JG', 'email' => 'joshua.garcia@example.com'],
        'tagline' => 'Daily equipment operations',
    ],
    'employee' => [
        'label' => 'Employee', 'prefix' => 'employee', 'home' => '/employee/dashboard',
        'demo' => ['id' => 'EMP-000003', 'name' => 'Camille Reyes', 'initials' => 'CR', 'email' => 'camille.reyes@example.com'],
        'tagline' => 'My equipment and requests',
    ],
];
