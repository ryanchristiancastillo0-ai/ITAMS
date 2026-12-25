<?php
declare(strict_types=1);

namespace Itams\Jobs;

use Itams\Contracts\ClockInterface;
use Itams\Contracts\NotificationRepositoryInterface;
use Itams\Contracts\PushTransportInterface;
use Itams\Notifications\NotificationCatalog;
use Itams\Push\PushResult;
use Itams\Push\PushSettings;
use Itams\Queue\JobResult;
use Itams\Repositories\PushDeliveryRepository;
use Itams\Repositories\PushSubscriptionRepository;
use Itams\Services\Push\PushNotificationService;
use Throwable;

/**
 * Allowlisted handler for job_type "push.send". Payload holds only {"delivery_id": N}.
 * Before every provider call it re-checks eligibility: ownership, active account, preferences, staleness.
 */
final class SendPushNotificationJob
{
    public const TYPE = PushNotificationService::JOB_TYPE;

    public function __construct(
        private readonly PushDeliveryRepository $deliveries,
        private readonly PushSubscriptionRepository $subscriptions,
        private readonly NotificationRepositoryInterface $notifications,
        private readonly PushSettings $settings,
        private readonly PushTransportInterface $transport,
        private readonly ClockInterface $clock,
    ) {
    }

    /** Worker pauses this job type while WEB_PUSH_ENABLED=false (jobs stay queued, attempts are not consumed). */
    public function isEnabled(): bool
    {
        return $this->settings->isEnabled();
    }

    /** @param array<string,mixed> $job */
    public function handle(array $job, string $nowUtc): JobResult
    {
        $deliveryId = self::deliveryId($job['payload'] ?? null);
        if ($deliveryId === null) {
            return JobResult::fail('invalid_payload', 'The push job payload is not valid.');
        }
        $delivery = $this->deliveries->find($deliveryId);
        if ($delivery === null) {
            return JobResult::fail('delivery_missing', 'The push delivery record for this job no longer exists.');
        }
        $status = (string) $delivery['status'];
        if (in_array($status, ['accepted', 'failed', 'uncertain', 'skipped'], true)) {
            return JobResult::ok(); // duplicate/leftover job for an already-settled delivery: clean up without sending again
        }
        if (!in_array($status, ['queued', 'retrying'], true)) {
            return JobResult::fail('invalid_state', 'The push delivery is not in a state that can be sent.');
        }
        if (!$this->settings->isConfigured()) {
            $this->deliveries->markFailed($deliveryId, null, 'config_invalid', 'Web Push configuration is incomplete.', $nowUtc);
            return JobResult::fail('config_invalid', 'Web Push configuration is incomplete.');
        }
        $notification = $this->notifications->find((string) $delivery['notification_id']);
        if ($notification === null) {
            $this->deliveries->markSkipped($deliveryId, 'notification_missing', 'The notification no longer exists.', $nowUtc);
            return JobResult::ok();
        }
        $sub = $this->subscriptions->findById((int) $delivery['subscription_id']);
        if ($sub === null || !PushNotificationService::isActive($sub, $nowUtc)) {
            $this->deliveries->markSkipped($deliveryId, 'subscription_inactive', 'The push subscription is no longer active.', $nowUtc);
            return JobResult::ok();
        }
        $recipientId = (string) $notification['to_employee_id'];
        if ((string) $sub['employee_id'] !== $recipientId) {
            // Account switching / stale ownership: never deliver another person's notification to this browser.
            $this->deliveries->markSkipped($deliveryId, 'ownership_mismatch', 'The push subscription no longer belongs to the intended recipient.', $nowUtc);
            return JobResult::ok();
        }
        $context = $this->subscriptions->recipientContext($recipientId);
        if ($context === null || $context['employee_status'] !== 'active' || $context['account_status'] !== 'Active' || $context['role_id'] === null) {
            $this->deliveries->markSkipped($deliveryId, 'recipient_inactive', 'The recipient account is no longer active.', $nowUtc);
            return JobResult::ok();
        }
        $prefs = $this->notifications->preferences($recipientId);
        if ($prefs !== null && ((!$prefs['pushEnabled']) || in_array((string) $notification['type'], $prefs['mutedTypes'], true))) {
            $this->deliveries->markSkipped($deliveryId, 'preferences_disabled', 'Push delivery is turned off by the recipient\'s preferences.', $nowUtc);
            return JobResult::ok();
        }
        $created = strtotime((string) $notification['created_at'] . ' UTC');
        $now = strtotime($nowUtc . ' UTC');
        if ($created !== false && $now !== false && ($now - $created) > $this->settings->ttlSeconds) {
            $this->deliveries->markSkipped($deliveryId, 'expired_notification', 'The notification is older than the push relevance window.', $nowUtc);
            return JobResult::ok();
        }
        // Build the payload before marking the delivery as processing so an unexpected error here
        // cannot leave the delivery stuck in "processing" and block every retry.
        $payload = $this->buildPayload($notification, $context['role_id']);
        $urgency = self::urgency((string) ($notification['priority'] ?? 'normal'));
        $subscriptionData = [
            'endpoint' => (string) $sub['endpoint'],
            'p256dh' => (string) $sub['p256dh'],
            'auth' => (string) $sub['auth'],
            'content_encoding' => (string) $sub['content_encoding'],
        ];
        if (!$this->deliveries->markProcessing($deliveryId, $nowUtc)) {
            return JobResult::fail('invalid_state', 'The push delivery changed before sending started.');
        }
        try {
            $result = $this->transport->send($subscriptionData, $payload, ['ttl' => $this->settings->ttlSeconds, 'urgency' => $urgency]);
        } catch (Throwable) {
            $this->deliveries->markUncertain($deliveryId, null, 'transport_exception', 'The push transport failed unexpectedly; the message was not resent.', $nowUtc);
            return JobResult::uncertain('delivery_uncertain', 'The push transport failed unexpectedly; the message was not resent automatically.');
        }

        return match ($result->outcome) {
            PushResult::ACCEPTED => $this->accepted($deliveryId, (int) $sub['id'], $result, $nowUtc),
            PushResult::RETRYABLE => $this->retryable($deliveryId, (int) $sub['id'], $job, $result, $nowUtc),
            PushResult::PERMANENT => $this->permanent($deliveryId, (int) $sub['id'], $result, $nowUtc),
            default => $this->uncertain($deliveryId, $result, $nowUtc),
        };
    }

    /** @param array<string,mixed> $job */
    public function recoverStale(array $job, string $nowUtc): JobResult
    {
        $deliveryId = self::deliveryId($job['payload'] ?? null);
        $delivery = $deliveryId !== null ? $this->deliveries->find($deliveryId) : null;
        if ($deliveryId === null || $delivery === null) {
            return JobResult::fail('stale_unrecoverable', 'The abandoned job could not be matched to a push delivery.');
        }
        $status = (string) $delivery['status'];
        if ($status === 'processing') {
            $this->deliveries->markUncertain($deliveryId, null, 'worker_interrupted', 'The worker stopped while this push may have been sent; it was not resent.', $nowUtc);
            return JobResult::uncertain('delivery_uncertain', 'The worker stopped while this push may have been sent; it was not resent automatically.');
        }
        if (in_array($status, ['queued', 'retrying'], true)) {
            if ((int) $job['attempts'] >= (int) $job['max_attempts']) {
                $this->deliveries->markFailed($deliveryId, null, 'max_attempts_exceeded', 'The push notification was not sent after its final attempt.', $nowUtc);
                return JobResult::fail('max_attempts_exceeded', 'The push notification was not sent after its final attempt.');
            }
            return JobResult::retry('stale_released', 'The job reservation expired; the job was released for another attempt.');
        }
        return JobResult::ok();
    }

    private function accepted(int $deliveryId, int $subscriptionId, PushResult $result, string $nowUtc): JobResult
    {
        $this->deliveries->markAccepted($deliveryId, $result->providerStatus, $nowUtc);
        $this->subscriptions->markUsed($subscriptionId, $nowUtc);
        return JobResult::ok();
    }

    /** @param array<string,mixed> $job */
    private function retryable(int $deliveryId, int $subscriptionId, array $job, PushResult $result, string $nowUtc): JobResult
    {
        if ((int) $job['attempts'] >= (int) $job['max_attempts']) {
            $this->deliveries->markFailed($deliveryId, $result->providerStatus, $result->errorCode, $result->message, $nowUtc);
            return JobResult::fail($result->errorCode, $result->message);
        }
        $this->deliveries->markRetrying($deliveryId, $result->providerStatus, $result->errorCode, $result->message, $nowUtc);
        return JobResult::retry($result->errorCode, $result->message, $result->retryAfterSeconds);
    }

    private function permanent(int $deliveryId, int $subscriptionId, PushResult $result, string $nowUtc): JobResult
    {
        if ($result->subscriptionExpired) {
            $this->subscriptions->disableById($subscriptionId, $nowUtc);
        }
        $this->deliveries->markFailed($deliveryId, $result->providerStatus, $result->errorCode, $result->message, $nowUtc);
        return JobResult::fail($result->errorCode, $result->message);
    }

    private function uncertain(int $deliveryId, PushResult $result, string $nowUtc): JobResult
    {
        $this->deliveries->markUncertain($deliveryId, $result->providerStatus, $result->errorCode, $result->message, $nowUtc);
        return JobResult::uncertain($result->errorCode, $result->message);
    }

    /**
     * Small structured payload for the Service Worker. URLs are internal paths built from stored notification
     * paths (allowlisted shape) plus the recipient's role prefix; never caller-supplied.
     * @param array<string,mixed> $notification
     * @return array<string,mixed>
     */
    private function buildPayload(array $notification, string $roleId): array
    {
        $id = (string) $notification['id'];
        $title = mb_substr(trim((string) $notification['title']), 0, 120);
        $body = trim((string) ($notification['message'] ?? ''));
        if ($body === '') {
            $body = $title;
        }
        $body = mb_substr($body, 0, 180);
        return [
            'notification_id' => $id,
            'type' => (string) $notification['type'],
            'title' => $title,
            'body' => $body,
            'url' => $this->resolveUrl($notification, $roleId),
            'tag' => 'itams-notification-' . $id,
            'icon' => $this->settings->icon,
            'created_at' => (string) $notification['created_at'],
        ];
    }

    /** @param array<string,mixed> $notification */
    private function resolveUrl(array $notification, string $roleId): string
    {
        $safePath = NotificationCatalog::safePath(mask_record_url($notification['path'] ?? null));
        $safeEmployeePath = NotificationCatalog::safePath(mask_record_url($notification['employee_path'] ?? null));
        if ($roleId === 'employee') {
            return '/employee' . ($safeEmployeePath ?? '/notifications');
        }
        $roles = require BASE_PATH . '/config/roles.php';
        $prefix = $roles[$roleId]['prefix'] ?? null;
        if (!is_string($prefix) || preg_match('/^[a-z\-]+$/', $prefix) !== 1) {
            return '/notifications';
        }
        return '/' . $prefix . ($safePath ?? '/notifications');
    }

    private static function urgency(string $priority): string
    {
        return match ($priority) {
            'urgent', 'high' => 'high',
            'low' => 'low',
            default => 'normal',
        };
    }

    private static function deliveryId(mixed $payload): ?int
    {
        if (!is_array($payload)) {
            return null;
        }
        $raw = $payload['delivery_id'] ?? null;
        if (is_int($raw) && $raw > 0) {
            return $raw;
        }
        if (is_string($raw) && ctype_digit($raw) && (int) $raw > 0) {
            return (int) $raw;
        }
        return null;
    }
}
