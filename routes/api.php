<?php
/** @var Itams\Http\ApiRouter $api */

use Itams\Http\ApiRouter;
use Itams\Http\Controllers\AccountController;
use Itams\Http\Controllers\AnalyticsController;
use Itams\Http\Controllers\CategoryController;
use Itams\Http\Controllers\DepartmentController;
use Itams\Http\Controllers\EmployeeController;
use Itams\Http\Controllers\IncidentController;
use Itams\Http\Controllers\LocationController;
use Itams\Http\Controllers\ShellController;
use Itams\Http\Controllers\NotificationController;
use Itams\Http\Controllers\ProductController;
use Itams\Http\Controllers\PushSubscriptionController;
use Itams\Http\Controllers\ReferenceController;
use Itams\Http\Controllers\SearchController;
use Itams\Http\Controllers\SupplierController;
use Itams\Http\Controllers\UserController;
use Itams\Http\Middleware\RequireAuthentication;
use Itams\Http\Middleware\VerifyCsrfToken;

// One line per endpoint. Order matters only where a fixed word ("form") shares a position with {id}: list the fixed one first.
$api->group([RequireAuthentication::class, VerifyCsrfToken::class], function (ApiRouter $api): void {
    $api->add('GET', '/api/auth/me', AccountController::class, 'me');
    $api->add('GET', '/api/account/preferences', AccountController::class, 'preferences');
    $api->add('PUT', '/api/account/preferences', AccountController::class, 'savePreferences');
    $api->add('GET', '/api/account/security', AccountController::class, 'security');
    $api->add('PUT', '/api/account/password', AccountController::class, 'changePassword');
    $api->add('POST', '/api/account/password/forgot-code', AccountController::class, 'forgotPasswordCode');
    $api->add('POST', '/api/account/password/reset-code', AccountController::class, 'resetPasswordCode');
    $api->add('GET', '/api/reference', ReferenceController::class, 'index');
    $api->add('GET', '/api/search', SearchController::class, 'index');

    $api->add('GET', '/api/departments', DepartmentController::class, 'index');
    $api->add('GET', '/api/departments/form', DepartmentController::class, 'form');
    $api->add('POST', '/api/departments', DepartmentController::class, 'store');
    $api->add('PUT', '/api/departments/{id}', DepartmentController::class, 'update');
    $api->add('PATCH', '/api/departments/{id}/active', DepartmentController::class, 'setActive');

    $api->add('GET', '/api/locations', LocationController::class, 'index');
    $api->add('GET', '/api/locations/form', LocationController::class, 'form');
    $api->add('POST', '/api/locations', LocationController::class, 'store');
    $api->add('PUT', '/api/locations/{id}', LocationController::class, 'update');
    $api->add('DELETE', '/api/locations/{id}', LocationController::class, 'destroy');

    $api->add('GET', '/api/categories', CategoryController::class, 'index');
    $api->add('POST', '/api/categories', CategoryController::class, 'store');
    $api->add('PUT', '/api/categories/{id}', CategoryController::class, 'update');
    $api->add('PATCH', '/api/categories/{id}/active', CategoryController::class, 'setActive');

    $api->add('GET', '/api/suppliers', SupplierController::class, 'index');
    $api->add('POST', '/api/suppliers', SupplierController::class, 'store');
    $api->add('PUT', '/api/suppliers/{id}', SupplierController::class, 'update');
    $api->add('PATCH', '/api/suppliers/{id}/active', SupplierController::class, 'setActive');

    $api->add('GET', '/api/products', ProductController::class, 'index');
    $api->add('GET', '/api/products/form', ProductController::class, 'form');
    $api->add('POST', '/api/products', ProductController::class, 'store');
    $api->add('PUT', '/api/products/{id}', ProductController::class, 'update');
    $api->add('PATCH', '/api/products/{id}/active', ProductController::class, 'setActive');

    $api->add('GET', '/api/employees', EmployeeController::class, 'index');
    $api->add('GET', '/api/employees/facets', EmployeeController::class, 'facets');
    $api->add('GET', '/api/employees/summary', EmployeeController::class, 'summary');
    $api->add('GET', '/api/employees/form', EmployeeController::class, 'form');
    $api->add('GET', '/api/employees/{id}', EmployeeController::class, 'show');
    $api->add('POST', '/api/employees', EmployeeController::class, 'store');
    $api->add('PUT', '/api/employees/{id}', EmployeeController::class, 'update');
    $api->add('PATCH', '/api/employees/{id}/active', EmployeeController::class, 'setActive');

    $api->add('GET', '/api/users', UserController::class, 'index');
    $api->add('GET', '/api/users/summary', UserController::class, 'summary');
    $api->add('GET', '/api/users/form', UserController::class, 'form');
    $api->add('POST', '/api/users', UserController::class, 'store');
    $api->add('PUT', '/api/users/{id}', UserController::class, 'update');
    $api->add('PATCH', '/api/users/{id}/role', UserController::class, 'setRole');
    $api->add('PATCH', '/api/users/{id}/active', UserController::class, 'setActive');

    $api->add('GET', '/api/incidents', IncidentController::class, 'index');
    $api->add('GET', '/api/incidents/facets', IncidentController::class, 'facets');
    $api->add('GET', '/api/incidents/summary', IncidentController::class, 'summary');
    $api->add('GET', '/api/incidents/form', IncidentController::class, 'form');
    $api->add('GET', '/api/incidents/{id}', IncidentController::class, 'show');
    $api->add('POST', '/api/incidents', IncidentController::class, 'store');
    $api->add('PATCH', '/api/incidents/{id}/start', IncidentController::class, 'start');
    $api->add('PATCH', '/api/incidents/{id}/resolve', IncidentController::class, 'resolve');
    $api->add('PATCH', '/api/incidents/{id}/close', IncidentController::class, 'close');
    $api->add('PATCH', '/api/incidents/{id}/declare-lost', IncidentController::class, 'declareLost');

    $api->add('GET', '/api/notifications', NotificationController::class, 'index');
    $api->add('GET', '/api/notifications/updates', NotificationController::class, 'updates');
    $api->add('POST', '/api/notifications/read-all', NotificationController::class, 'readAll');
    $api->add('POST', '/api/notifications/read', NotificationController::class, 'bulkRead');
    $api->add('POST', '/api/notifications/unread', NotificationController::class, 'bulkUnread');
    $api->add('POST', '/api/notifications/{id}/read', NotificationController::class, 'read');
    $api->add('POST', '/api/notifications/{id}/unread', NotificationController::class, 'unread');
    $api->add('GET', '/api/notifications/preferences', NotificationController::class, 'preferences');
    $api->add('PUT', '/api/notifications/preferences', NotificationController::class, 'savePreferences');

    $api->add('GET', '/api/push/public-key', PushSubscriptionController::class, 'publicKey');
    $api->add('GET', '/api/push/status', PushSubscriptionController::class, 'status');
    $api->add('POST', '/api/push/subscribe', PushSubscriptionController::class, 'subscribe');
    $api->add('POST', '/api/push/unsubscribe', PushSubscriptionController::class, 'unsubscribe');
    $api->add('POST', '/api/push/test', PushSubscriptionController::class, 'test');

    $api->add('GET', '/api/shell/counters', ShellController::class, 'counters');

    $api->add('GET', '/api/analytics/options', AnalyticsController::class, 'options');
    $api->add('GET', '/api/analytics/overview', AnalyticsController::class, 'overview');
    $api->add('GET', '/api/analytics/inventory', AnalyticsController::class, 'inventory');
    $api->add('GET', '/api/analytics/demand', AnalyticsController::class, 'demand');
    $api->add('GET', '/api/analytics/maintenance', AnalyticsController::class, 'maintenance');
    $api->add('GET', '/api/analytics/reorder', AnalyticsController::class, 'reorder');
    $api->add('GET', '/api/analytics/insights', AnalyticsController::class, 'insights');
    $api->add('GET', '/api/analytics/financial', AnalyticsController::class, 'financial');
    $api->add('POST', '/api/analytics/export', AnalyticsController::class, 'export');
});
