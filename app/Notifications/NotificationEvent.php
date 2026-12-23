<?php
declare(strict_types=1);

namespace Itams\Notifications;

/**
 * One business event that should reach people. `key` identifies the event (e.g. "request.submitted:REQ-000021") so the same
 * person is never notified twice about it, even if the code that raises it runs again.
 */
final class NotificationEvent
{
    /**
     * @param list<string> $toEmployees specific people
     * @param list<string> $toRoles everyone active who holds one of these roles
     */
    public function __construct(
        public readonly string $key,
        public readonly string $type,
        public readonly string $category,
        public readonly string $title,
        public readonly ?string $message = null,
        public readonly string $priority = 'normal',
        public readonly ?string $actorId = null,
        public readonly ?string $referenceType = null,
        public readonly ?string $referenceId = null,
        public readonly ?string $path = null,
        public readonly ?string $employeePath = null,
        public readonly array $toEmployees = [],
        public readonly array $toRoles = [],
    ) {
    }
}
