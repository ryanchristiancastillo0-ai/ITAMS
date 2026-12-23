<?php
declare(strict_types=1);

namespace Itams\Repositories;

use PDOException;

/** push_deliveries: one row per (notification, device subscription), with unique-key duplicate prevention. */
final class PushDeliveryRepository extends PdoRepository
{
    /** Returns the new delivery id, or null when this notification was already queued for this device. */
    public function createQueuedIfNew(string $notificationId, int $subscriptionId, string $nowUtc): ?int
    {
        $existing = $this->one('SELECT id FROM push_deliveries WHERE notification_id = ? AND subscription_id = ?', [$notificationId, $subscriptionId]);
        if ($existing !== null) {
            return null;
        }
        try {
            $this->run(
                "INSERT INTO push_deliveries (notification_id, subscription_id, status, attempts, created_at, updated_at) VALUES (?, ?, 'queued', 0, ?, ?)",
                [$notificationId, $subscriptionId, $nowUtc, $nowUtc]
            );
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[0] ?? $e->getCode()) === '23000') {
                return null;
            }
            throw $e;
        }
    }

    /** @return array<string,mixed>|null */
    public function find(int $id): ?array
    {
        return $this->one('SELECT * FROM push_deliveries WHERE id = ?', [$id]);
    }

    public function markProcessing(int $id, string $nowUtc): bool
    {
        return $this->run(
            "UPDATE push_deliveries SET status = 'processing', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status IN ('queued','retrying')",
            [$nowUtc, $id]
        ) === 1;
    }

    public function markAccepted(int $id, ?int $providerStatus, string $nowUtc): void
    {
        $this->run(
            "UPDATE push_deliveries SET status = 'accepted', provider_status = ?, accepted_at = ?, error_code = NULL, error_message = NULL, updated_at = ? WHERE id = ?",
            [$providerStatus, $nowUtc, $nowUtc, $id]
        );
    }

    public function markRetrying(int $id, ?int $providerStatus, string $errorCode, string $errorMessage, string $nowUtc): void
    {
        $this->run(
            "UPDATE push_deliveries SET status = 'retrying', provider_status = ?, error_code = ?, error_message = ?, updated_at = ? WHERE id = ?",
            [$providerStatus, $errorCode, self::clip($errorMessage), $nowUtc, $id]
        );
    }

    public function markFailed(int $id, ?int $providerStatus, string $errorCode, string $errorMessage, string $nowUtc): void
    {
        $this->run(
            "UPDATE push_deliveries SET status = 'failed', provider_status = ?, error_code = ?, error_message = ?, failed_at = ?, updated_at = ? WHERE id = ?",
            [$providerStatus, $errorCode, self::clip($errorMessage), $nowUtc, $nowUtc, $id]
        );
    }

    public function markUncertain(int $id, ?int $providerStatus, string $errorCode, string $errorMessage, string $nowUtc): void
    {
        $this->run(
            "UPDATE push_deliveries SET status = 'uncertain', provider_status = ?, error_code = ?, error_message = ?, updated_at = ? WHERE id = ?",
            [$providerStatus, $errorCode, self::clip($errorMessage), $nowUtc, $id]
        );
    }

    public function markSkipped(int $id, string $errorCode, string $errorMessage, string $nowUtc): void
    {
        $this->run(
            "UPDATE push_deliveries SET status = 'skipped', error_code = ?, error_message = ?, updated_at = ? WHERE id = ?",
            [$errorCode, self::clip($errorMessage), $nowUtc, $id]
        );
    }

    /** Most recent push delivery addressed to a person (by notification recipient), for settings diagnostics. */
    public function latestForEmployee(string $employeeId): ?array
    {
        return $this->one(
            'SELECT d.id, d.status, d.attempts, d.error_code, d.created_at, d.accepted_at, d.failed_at
             FROM push_deliveries d JOIN notifications n ON n.id = d.notification_id
             WHERE n.to_employee_id = ? ORDER BY d.id DESC LIMIT 1',
            [$employeeId]
        );
    }

    public function pruneTerminalBefore(string $cutoffUtc): int
    {
        return $this->run("DELETE FROM push_deliveries WHERE status IN ('accepted','failed','skipped') AND updated_at < ?", [$cutoffUtc]);
    }

    private static function clip(string $message): string
    {
        $message = trim(preg_replace('/\s+/', ' ', $message) ?? '');
        return mb_substr($message, 0, 500);
    }
}
