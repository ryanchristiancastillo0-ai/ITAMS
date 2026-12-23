<?php
declare(strict_types=1);

namespace Itams\Repositories;

/** password_resets: hashed, single-use password reset tokens. */
final class PasswordResetRepository extends PdoRepository
{
    /** @param array{user_id:string,employee_id:string,token_hash:string,requested_email:string,requested_ip:?string,expires_at:string,created_at:string} $r */
    public function create(array $r): int
    {
        $this->run(
            'INSERT INTO password_resets (user_id, employee_id, token_hash, requested_email, requested_ip, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$r['user_id'], $r['employee_id'], $r['token_hash'], $r['requested_email'], $r['requested_ip'], $r['expires_at'], $r['created_at']]
        );
        return (int) $this->pdo->lastInsertId();
    }

    /** @return array<string,mixed>|null */
    public function findValidByHash(string $tokenHash, string $nowUtc): ?array
    {
        return $this->one(
            'SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? LIMIT 1',
            [$tokenHash, $nowUtc]
        );
    }

    /** Atomically consumes a token; returns false when another request already used it. */
    public function markUsed(int $id, string $nowUtc): bool
    {
        return $this->run('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL', [$nowUtc, $id]) === 1;
    }

    /** Invalidate every outstanding link for one account (new request, or password just changed). */
    public function invalidateForUser(string $userId, string $nowUtc): int
    {
        return $this->run('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [$nowUtc, $userId]);
    }

    public function deleteOlderThan(string $cutoffUtc): int
    {
        return $this->run('DELETE FROM password_resets WHERE created_at < ?', [$cutoffUtc]);
    }
}
