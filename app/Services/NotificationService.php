<?php
declare(strict_types=1);

namespace Itams\Services;

use DateTimeZone;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\NotificationRepositoryInterface;
use Itams\Contracts\RecipientResolverInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\ValidationException;
use Itams\Notifications\NotificationCatalog;
use Itams\Notifications\NotificationEvent;
use Itams\Services\Push\PushNotificationService;

/**
 * Raises notifications. Business code (a service that approved a request, the reminder task) calls notify() inside its own
 * transaction, so the notification exists only if the business change really happened and rolls back with it.
 */
final class NotificationService
{
    public function __construct(
        private readonly NotificationRepositoryInterface $notifications,
        private readonly RecipientResolverInterface $recipients,
        private readonly IdGeneratorInterface $ids,
        private readonly TransactionManagerInterface $tx,
        private readonly ClockInterface $clock,
        private readonly PushNotificationService $push,
    ) {
    }

    /**
     * @param ?int $onlySubscriptionId when set (test notification), Web Push goes only to that one device subscription
     * @return int how many people received a NEW notification (people who already had this event are skipped)
     */
    public function notify(NotificationEvent $e, ?int $onlySubscriptionId = null): int
    {
        $this->validate($e);
        $targets = [...$e->toEmployees];
        foreach ($e->toRoles as $role) {
            array_push($targets, ...$this->recipients->withRole($role));
        }
        // The person who caused the event does not need to be told about it.
        $targets = array_values(array_diff(array_unique($targets), [$e->actorId ?? '']));
        $targets = $this->recipients->onlyActive($targets);

        return $this->tx->run(function () use ($e, $targets, $onlySubscriptionId): int {
            $at = $this->clock->now()->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
            $created = 0;
            foreach ($targets as $to) {
                if ($this->notifications->exists($to, $e->key)) {
                    continue;
                }
                $notificationId = $this->ids->next('notifications', 'NTF-', 6);
                $inserted = $this->notifications->insert([
                    'id' => $notificationId, 'to' => $to, 'actorId' => $e->actorId, 'type' => $e->type, 'category' => $e->category,
                    'priority' => $e->priority, 'title' => $e->title, 'message' => $e->message, 'referenceType' => $e->referenceType, 'referenceId' => $e->referenceId,
                    'path' => NotificationCatalog::safePath(mask_record_url($e->path)), 'employeePath' => NotificationCatalog::safePath(mask_record_url($e->employeePath)),
                    'eventKey' => $e->key, 'at' => $at, 'seq' => (int) $this->ids->next('notification_change', '', 1),
                ]);
                if ($inserted) {
                    // Web Push delivery jobs join this same transaction: they disappear if the business change rolls back.
                    $this->push->dispatchForNotification($notificationId, $to, $e->type, $e->title, $e->message, $e->path, $e->employeePath, $onlySubscriptionId);
                }
                $created += $inserted ? 1 : 0;
            }
            return $created;
        });
    }

    private function validate(NotificationEvent $e): void
    {
        $bad = [];
        if ($e->key === '' || strlen($e->key) > 120) {
            $bad['key'] = 'A notification needs an event key of up to 120 characters.';
        }
        if (!in_array($e->category, NotificationCatalog::CATEGORIES, true)) {
            $bad['category'] = 'Unknown category.';
        }
        if (!in_array($e->priority, NotificationCatalog::PRIORITIES, true)) {
            $bad['priority'] = 'Unknown priority.';
        }
        if (!in_array($e->type, NotificationCatalog::TYPES, true)) {
            $bad['type'] = 'Unknown type.';
        }
        if (trim($e->title) === '' || mb_strlen($e->title) > 300 || ($e->message !== null && mb_strlen($e->message) > 300)) {
            $bad['title'] = 'Title is required (300 characters at most).';
        }
        if ($e->toEmployees === [] && $e->toRoles === []) {
            $bad['recipients'] = 'Nobody to notify.';
        }
        if ($bad !== []) {
            throw new ValidationException($bad);
        }
    }
}
