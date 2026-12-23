<?php
declare(strict_types=1);

namespace Itams\Notifications;

/** The allowed vocabulary for notifications. Semantic colors and icons live in the browser (core/notifications/appearance.js), never here. */
final class NotificationCatalog
{
    public const CATEGORIES = ['information', 'success', 'warning', 'critical', 'assignment', 'pending', 'system', 'rejection'];
    public const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
    /** Module groups: used for filters and for the per-person "mute this kind" preference. */
    public const TYPES = ['request', 'assignment', 'return', 'incident', 'clearance', 'retirement', 'stock', 'count', 'warranty', 'repair', 'system'];

    /** Only plain internal paths such as /requests/REQ-000021 are accepted; anything else is dropped so a notification can never redirect off-site. */
    public static function safePath(?string $path): ?string
    {
        if ($path === null || $path === '') {
            return null;
        }
        return preg_match('#^/[A-Za-z0-9\-_]+(/[A-Za-z0-9\-_.]+)*$#', $path) === 1 && strlen($path) <= 200 ? $path : null;
    }
}
