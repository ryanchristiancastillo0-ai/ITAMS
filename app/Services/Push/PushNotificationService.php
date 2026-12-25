<?php
declare(strict_types=1);

namespace Itams\Services\Push;

use Itams\Contracts\ClockInterface;
use Itams\Contracts\JobDispatcherInterface;
use Itams\Contracts\NotificationRepositoryInterface;
use Itams\Push\PushSettings;
use Itams\Queue\QueueSettings;
use Itams\Repositories\PushDeliveryRepository;
use Itams\Repositories\PushSubscriptionRepository;

/**
 * Turns an existing notification into Web Push delivery jobs. Called by NotificationService INSIDE the notification's
 * transaction, so a rolled-back business change leaves no delivery rows and no push jobs.
 * In sync mode the actual provider call runs after the outermost transaction commits; in database mode the CLI worker sends it.
 */
final class PushNotificationService
{
    public const JOB_TYPE = 'push.send';

    public function __construct(
        private readonly PushSettings $settings,
        private readonly PushSubscriptionRepository $subscriptions,
        private readonly PushDeliveryRepository $deliveries,
        private readonly NotificationRepositoryInterface $notifications,
        private readonly JobDispatcherInterface $queue,
        private readonly QueueSettings $queueSettings,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * Queue one push job per eligible active device subscription of the recipient.
     * @return int number of new delivery jobs queued
     */
    public function dispatchForNotification(
        string $notificationId,
        string $employeeId,
        string $type,
        string $title,
        ?string $message = null,
        ?string $path = null,
        ?string $employeePath = null,
        ?int $onlySubscriptionId = null,
    ): int {
        if (!$this->settings->isConfigured()) {
            return 0;
        }
        $prefs = $this->notifications->preferences($employeeId) ?? ['sound' => false, 'toast' => true, 'mutedTypes' => [], 'pushEnabled' => true];
        if (!$prefs['pushEnabled'] || in_array($type, $prefs['mutedTypes'], true)) {
            return 0;
        }
        $nowUtc = $this->nowUtc();
        if ($onlySubscriptionId !== null) {
            $sub = $this->subscriptions->findById($onlySubscriptionId);
            $subs = ($sub !== null && (string) $sub['employee_id'] === $employeeId && self::isActive($sub, $nowUtc)) ? [$sub] : [];
        } else {
            $subs = $this->subscriptions->activeByEmployee($employeeId, $nowUtc);
        }
        $queued = 0;
        foreach ($subs as $sub) {
            $subId = (int) $sub['id'];
            $deliveryId = $this->deliveries->createQueuedIfNew($notificationId, $subId, $nowUtc);
            if ($deliveryId === null) {
                continue;
            }
            $this->queue->enqueue(
                $this->queueSettings->queue,
                self::JOB_TYPE,
                ['delivery_id' => $deliveryId],
                'push:delivery:' . $deliveryId,
                $nowUtc,
                $this->settings->maxAttempts,
            );
            $queued++;
        }
        return $queued;
    }

    /** @param array<string,mixed> $sub */
    public static function isActive(array $sub, string $nowUtc): bool
    {
        if ((int) ($sub['enabled'] ?? 0) !== 1) {
            return false;
        }
        if (($sub['revoked_at'] ?? null) !== null && $sub['revoked_at'] !== '') {
            return false;
        }
        if (($sub['expires_at'] ?? null) !== null && $sub['expires_at'] !== '' && (string) $sub['expires_at'] <= $nowUtc) {
            return false;
        }
        return true;
    }

    private function nowUtc(): string
    {
        return $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }
}
