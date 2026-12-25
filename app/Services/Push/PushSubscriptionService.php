<?php
declare(strict_types=1);

namespace Itams\Services\Push;

use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\NotificationRepositoryInterface;
use Itams\Exceptions\RuleViolationException;
use Itams\Exceptions\ThrottledException;
use Itams\Exceptions\ValidationException;
use Itams\Notifications\NotificationEvent;
use Itams\Push\PushSettings;
use Itams\Push\WebPushCrypto;
use Itams\Push\WebPushTransport;
use Itams\Repositories\PushDeliveryRepository;
use Itams\Repositories\PushSubscriptionRepository;
use Itams\Services\NotificationService;

/**
 * Device push subscriptions and the account-wide push switch. The person always comes from the session; no user id is
 * accepted from the request. Endpoints and keys are validated; endpoints are hashed for lookup and never logged.
 */
final class PushSubscriptionService
{
    private const SUBSCRIBE_LIMIT = 20;
    private const TEST_LIMIT = 5;
    private const WINDOW_SECONDS = 60;

    public function __construct(
        private readonly AuthorizerInterface $auth,
        private readonly PushSettings $settings,
        private readonly PushSubscriptionRepository $subscriptions,
        private readonly NotificationRepositoryInterface $notifications,
        private readonly NotificationService $notificationService,
        private readonly ClockInterface $clock,
        private readonly ?PushDeliveryRepository $deliveries = null,
    ) {
    }

    /** Public configuration for the browser: never includes the private key. */
    public function publicConfig(): array
    {
        $configured = $this->settings->isConfigured();
        return ['enabled' => $configured, 'publicKey' => $configured ? $this->settings->publicKey : null];
    }

    /** Status of the signed-in person: account switch, this browser endpoint (by hash) and active device count. */
    public function status(?string $endpointHash): array
    {
        $me = $this->auth->userId();
        $nowUtc = $this->nowUtc();
        $prefs = $this->notifications->preferences($me);
        $pushEnabled = $prefs === null ? true : (bool) ($prefs['pushEnabled'] ?? true);
        $hash = is_string($endpointHash) && preg_match('/^[a-f0-9]{64}$/', $endpointHash) === 1 ? $endpointHash : null;
        $current = $hash !== null ? $this->subscriptions->findByHash($hash) : null;
        $owned = $current !== null && (string) $current['employee_id'] === $me;
        $last = $this->deliveries?->latestForEmployee($me);
        return [
            'configured' => $this->settings->isConfigured(),
            'pushEnabled' => $pushEnabled,
            'currentDevice' => [
                'registered' => $owned,
                'enabled' => $owned && PushNotificationService::isActive((array) $current, $nowUtc),
            ],
            'activeDevices' => $this->subscriptions->countActiveByEmployee($me, $nowUtc),
            'lastDelivery' => $last !== null ? [
                'id' => (int) $last['id'],
                'status' => (string) $last['status'],
                'attempts' => (int) $last['attempts'],
                'errorCode' => $last['error_code'] !== null ? (string) $last['error_code'] : null,
                'createdAt' => (string) $last['created_at'],
                'acceptedAt' => $last['accepted_at'] !== null ? (string) $last['accepted_at'] : null,
            ] : null,
        ];
    }

    /** Register or refresh this browser subscription for the signed-in person. */
    public function subscribe(array $data): array
    {
        $this->throttle('subscribe', self::SUBSCRIBE_LIMIT);
        if (!$this->settings->isConfigured()) {
            throw new RuleViolationException('Web Push is not available on this server.');
        }
        $me = $this->auth->userId();
        $endpoint = is_string($data['endpoint'] ?? null) ? trim($data['endpoint']) : '';
        $keys = is_array($data['keys'] ?? null) ? $data['keys'] : [];
        $p256dh = is_string($keys['p256dh'] ?? null) ? trim($keys['p256dh']) : '';
        $authSecret = is_string($keys['auth'] ?? null) ? trim($keys['auth']) : '';
        $encoding = is_string($data['content_encoding'] ?? null) ? strtolower(trim($data['content_encoding'])) : 'aes128gcm';
        if ($encoding === '') {
            $encoding = 'aes128gcm';
        }

        $errors = [];
        if (!WebPushTransport::safeEndpoint($endpoint)) {
            $errors['endpoint'] = 'The push subscription endpoint is not supported.';
        }
        if (!WebPushCrypto::isValidPublicKey($p256dh)) {
            $errors['keys'] = 'The browser public key is not valid.';
        }
        if (!WebPushCrypto::isValidAuthSecret($authSecret)) {
            $errors['keys'] = 'The browser auth secret is not valid.';
        }
        if ($encoding !== 'aes128gcm') {
            $errors['content_encoding'] = 'Only aes128gcm push subscriptions are supported.';
        }
        if ($errors !== []) {
            throw new ValidationException($errors);
        }
        $deviceName = self::cleanText($data['device_name'] ?? null, 120);
        $browserName = self::cleanText($data['browser_name'] ?? null, 80);
        $expiresAt = null;
        $expiration = $data['expirationTime'] ?? null;
        if ((is_int($expiration) || (is_string($expiration) && ctype_digit($expiration))) && (int) $expiration > 0) {
            $seconds = (int) floor(((int) $expiration) / 1000);
            if ($seconds > time()) {
                $expiresAt = gmdate('Y-m-d H:i:s', $seconds);
            }
        }
        $row = $this->subscriptions->upsert($me, [
            'endpoint' => $endpoint,
            'endpoint_hash' => hash('sha256', $endpoint),
            'p256dh' => $p256dh,
            'auth' => $authSecret,
            'content_encoding' => $encoding,
            'device_name' => $deviceName,
            'browser_name' => $browserName,
            'expires_at' => $expiresAt,
        ], $this->nowUtc());
        return ['registered' => true, 'enabled' => true, 'subscription_id' => (int) $row['id']];
    }

    /** Disable the current browser's subscription for the signed-in person only; other devices stay active. */
    public function unsubscribe(array $data): array
    {
        $this->throttle('unsubscribe', self::SUBSCRIBE_LIMIT);
        $me = $this->auth->userId();
        $endpoint = is_string($data['endpoint'] ?? null) ? trim($data['endpoint']) : '';
        $hash = is_string($data['endpoint_hash'] ?? null) ? strtolower(trim($data['endpoint_hash'])) : '';
        if ($endpoint !== '' && WebPushTransport::safeEndpoint($endpoint)) {
            $hash = hash('sha256', $endpoint);
        }
        if (preg_match('/^[a-f0-9]{64}$/', $hash) !== 1) {
            throw new ValidationException(['endpoint' => 'The push subscription could not be identified.']);
        }
        $changed = $this->subscriptions->disableByHashForEmployee($me, $hash, $this->nowUtc());
        return ['registered' => false, 'enabled' => false, 'changed' => $changed > 0];
    }

    /**
     * Queue a real (test) notification for the signed-in person's current authorized device.
     * The user cannot choose another recipient or destination.
     */
    public function sendTest(array $data): array
    {
        $this->throttle('test', self::TEST_LIMIT);
        if (!$this->settings->isConfigured()) {
            throw new RuleViolationException('Web Push is not available on this server.');
        }
        $me = $this->auth->userId();
        $prefs = $this->notifications->preferences($me);
        if ($prefs !== null && !($prefs['pushEnabled'] ?? true)) {
            throw new RuleViolationException('Push notifications are turned off for your account.');
        }
        $nowUtc = $this->nowUtc();
        $hash = is_string($data['endpoint_hash'] ?? null) ? strtolower(trim($data['endpoint_hash'])) : '';
        $target = null;
        if ($hash !== '') {
            if (preg_match('/^[a-f0-9]{64}$/', $hash) !== 1) {
                throw new ValidationException(['endpoint_hash' => 'The device identifier is not valid.']);
            }
            $row = $this->subscriptions->findByHash($hash);
            if ($row !== null && (string) $row['employee_id'] === $me && PushNotificationService::isActive($row, $nowUtc)) {
                $target = $row;
            }
        } else {
            $active = $this->subscriptions->activeByEmployee($me, $nowUtc);
            $target = $active !== [] ? $active[count($active) - 1] : null;
        }
        if ($target === null) {
            throw new RuleViolationException('Enable push notifications on this device first.');
        }
        $event = new NotificationEvent(
            key: 'push.test:' . bin2hex(random_bytes(8)),
            type: 'system',
            category: 'information',
            title: 'Test push notification',
            message: 'Web Push is working on this device.',
            priority: 'normal',
            path: '/notifications',
            employeePath: '/notifications',
            toEmployees: [$me],
        );
        $created = $this->notificationService->notify($event, (int) $target['id']);
        if ($created < 1) {
            throw new RuleViolationException('The test notification could not be queued.');
        }
        $latest = $this->deliveries?->latestForEmployee($me);
        $status = is_array($latest) ? (string) ($latest['status'] ?? 'queued') : 'queued';
        $message = match ($status) {
            'accepted' => 'Test notification accepted by the push provider. Delivery depends on the device and browser.',
            'queued', 'retrying', 'processing' => 'Test notification queued.',
            'skipped' => 'Test notification was skipped: ' . ((string) ($latest['error_message'] ?? 'delivery conditions were not met.')),
            'failed', 'uncertain' => 'Test notification could not be delivered: ' . ((string) ($latest['error_message'] ?? 'the push provider did not confirm delivery.')),
            default => 'Test notification queued.',
        };
        return [
            'queued' => in_array($status, ['queued', 'retrying', 'processing'], true),
            'status' => $status,
            'subscription_id' => (int) $target['id'],
            'message' => $message,
        ];
    }

    private function throttle(string $action, int $limit): void
    {
        if (session_status() !== PHP_SESSION_ACTIVE && PHP_SAPI !== 'cli') {
            return; // web request without a session
        }
        $now = time();
        $buckets = is_array($_SESSION['push_throttle'] ?? null) ? $_SESSION['push_throttle'] : [];
        $recent = array_values(array_filter((array) ($buckets[$action] ?? []), static fn ($t): bool => is_int($t) && $t > $now - self::WINDOW_SECONDS));
        if (count($recent) >= $limit) {
            throw new ThrottledException('Too many push notification requests. Please wait a moment and try again.');
        }
        $recent[] = $now;
        $buckets[$action] = $recent;
        $_SESSION['push_throttle'] = $buckets;
    }

    private static function cleanText(mixed $value, int $max): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = trim(preg_replace('/[\x00-\x1F\x7F]+/', ' ', $value) ?? '');
        if ($value === '') {
            return null;
        }
        return mb_substr($value, 0, $max);
    }

    private function nowUtc(): string
    {
        return $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }
}
