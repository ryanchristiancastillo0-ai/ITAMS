<?php
declare(strict_types=1);

namespace Itams\Repositories;

use PDOException;

/** push_subscriptions: one browser push endpoint per row, owned by exactly one account at a time. */
final class PushSubscriptionRepository extends PdoRepository
{
    /**
     * Register or re-activate this browser endpoint for the signed-in employee.
     * A shared computer moves the endpoint to the new account (never two accounts at once).
     * @param array{endpoint:string,endpoint_hash:string,p256dh:string,auth:string,content_encoding:string,device_name:?string,browser_name:?string,expires_at:?string} $d
     * @return array<string,mixed>
     */
    public function upsert(string $employeeId, array $d, string $nowUtc): array
    {
        $existing = $this->findByHash($d['endpoint_hash']);
        if ($existing === null) {
            try {
                $this->run(
                    'INSERT INTO push_subscriptions (employee_id, endpoint, endpoint_hash, p256dh, auth, content_encoding, device_name, browser_name, enabled, expires_at, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)',
                    [$employeeId, $d['endpoint'], $d['endpoint_hash'], $d['p256dh'], $d['auth'], $d['content_encoding'], $d['device_name'], $d['browser_name'], $d['expires_at'], $nowUtc, $nowUtc]
                );
                $id = (int) $this->pdo->lastInsertId();
                return (array) $this->findById($id);
            } catch (PDOException $e) {
                if (($e->errorInfo[0] ?? $e->getCode()) !== '23000') {
                    throw $e;
                }
                $existing = $this->findByHash($d['endpoint_hash']);
                if ($existing === null) {
                    throw $e;
                }
            }
        }
        $this->run(
            'UPDATE push_subscriptions SET employee_id = ?, endpoint = ?, p256dh = ?, auth = ?, content_encoding = ?, device_name = ?, browser_name = ?, enabled = 1, revoked_at = NULL, expires_at = ?, updated_at = ?
             WHERE id = ?',
            [$employeeId, $d['endpoint'], $d['p256dh'], $d['auth'], $d['content_encoding'], $d['device_name'], $d['browser_name'], $d['expires_at'], $nowUtc, (int) $existing['id']]
        );
        return (array) $this->findById((int) $existing['id']);
    }

    /** @return array<string,mixed>|null */
    public function findById(int $id): ?array
    {
        return $this->one('SELECT * FROM push_subscriptions WHERE id = ?', [$id]);
    }

    /** @return array<string,mixed>|null */
    public function findByHash(string $endpointHash): ?array
    {
        return $this->one('SELECT * FROM push_subscriptions WHERE endpoint_hash = ?', [$endpointHash]);
    }

    /** @return list<array<string,mixed>> */
    public function activeByEmployee(string $employeeId, string $nowUtc): array
    {
        return $this->query(
            "SELECT * FROM push_subscriptions
             WHERE employee_id = ? AND enabled = 1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
             ORDER BY id ASC",
            [$employeeId, $nowUtc]
        );
    }

    public function countActiveByEmployee(string $employeeId, string $nowUtc): int
    {
        return (int) $this->scalar(
            "SELECT COUNT(*) FROM push_subscriptions WHERE employee_id = ? AND enabled = 1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)",
            [$employeeId, $nowUtc]
        );
    }

    /** Revoke one browser endpoint for its current owner only. Other devices/users are untouched. */
    public function disableByHashForEmployee(string $employeeId, string $endpointHash, string $nowUtc): int
    {
        return $this->run(
            'UPDATE push_subscriptions SET enabled = 0, revoked_at = ?, updated_at = ? WHERE endpoint_hash = ? AND employee_id = ? AND enabled = 1',
            [$nowUtc, $nowUtc, $endpointHash, $employeeId]
        );
    }

    public function disableById(int $id, string $nowUtc): void
    {
        $this->run('UPDATE push_subscriptions SET enabled = 0, revoked_at = ?, updated_at = ? WHERE id = ? AND enabled = 1', [$nowUtc, $nowUtc, $id]);
    }

    public function markUsed(int $id, string $nowUtc): void
    {
        $this->run('UPDATE push_subscriptions SET last_used_at = ?, updated_at = ? WHERE id = ?', [$nowUtc, $nowUtc, $id]);
    }

    /**
     * Recipient eligibility data for delivery time re-checks: active employee + active account + role.
     * @return array{employee_status:string,account_status:?string,role_id:?string}|null
     */
    public function recipientContext(string $employeeId): ?array
    {
        $row = $this->one(
            'SELECT e.status AS employee_status, u.status AS account_status, u.role_id AS role_id
             FROM employees e LEFT JOIN users u ON u.employee_id = e.id WHERE e.id = ?',
            [$employeeId]
        );
        if ($row === null) {
            return null;
        }
        return [
            'employee_status' => (string) $row['employee_status'],
            'account_status' => $row['account_status'] !== null ? (string) $row['account_status'] : null,
            'role_id' => $row['role_id'] !== null ? (string) $row['role_id'] : null,
        ];
    }

    /** Housekeeping: delete long-revoked subscriptions and their deliveries. */
    public function pruneRevokedBefore(string $cutoffUtc): int
    {
        return $this->run('DELETE FROM push_subscriptions WHERE enabled = 0 AND revoked_at IS NOT NULL AND revoked_at < ?', [$cutoffUtc]);
    }
}
