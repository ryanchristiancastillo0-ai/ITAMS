<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\UserRepositoryInterface;

final class PdoUserRepository extends PdoRepository implements UserRepositoryInterface
{
    public function findByEmail(string $email): ?array
    {
        $r = $this->one(
            'SELECT u.id, u.employee_id, u.email, u.role_id, u.status, u.password_hash, e.name, e.status AS employee_status, e.avatar_url
             FROM users u JOIN employees e ON e.id = u.employee_id WHERE LOWER(u.email) = LOWER(?)',
            [$email]
        );
        return $r ? [
            'id' => (string) $r['id'], 'employeeId' => (string) $r['employee_id'], 'name' => (string) $r['name'], 'email' => (string) $r['email'],
            'roleId' => (string) $r['role_id'], 'status' => (string) $r['status'], 'employeeStatus' => (string) $r['employee_status'],
            'passwordHash' => $r['password_hash'] !== null ? (string) $r['password_hash'] : null,
            'avatarUrl' => $r['avatar_url'] !== null && trim((string) $r['avatar_url']) !== '' ? trim((string) $r['avatar_url']) : null,
        ] : null;
    }

    public function findByEmployeeId(string $employeeId): ?array
    {
        $r = $this->one(
            'SELECT u.id, u.employee_id, u.email, u.role_id, u.status, u.password_hash, e.name, e.status AS employee_status, e.avatar_url
             FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.employee_id = ?',
            [$employeeId]
        );
        return $r ? [
            'id' => (string) $r['id'], 'employeeId' => (string) $r['employee_id'], 'name' => (string) $r['name'], 'email' => (string) $r['email'],
            'roleId' => (string) $r['role_id'], 'status' => (string) $r['status'], 'employeeStatus' => (string) $r['employee_status'],
            'passwordHash' => $r['password_hash'] !== null ? (string) $r['password_hash'] : null,
            'avatarUrl' => $r['avatar_url'] !== null && trim((string) $r['avatar_url']) !== '' ? trim((string) $r['avatar_url']) : null,
        ] : null;
    }

    public function passwordHashFor(string $employeeId): ?string
    {
        $v = $this->scalar('SELECT password_hash FROM users WHERE employee_id = ?', [$employeeId]);
        return is_string($v) && $v !== '' ? $v : null;
    }

    public function updatePasswordHash(string $employeeId, string $hash): void
    {
        $this->run('UPDATE users SET password_hash = ? WHERE employee_id = ?', [$hash, $employeeId]);
    }

    public function touchLastLogin(string $userId, string $date): void
    {
        $this->run('UPDATE users SET last_login_at = ? WHERE id = ?', [$date, $userId]);
    }

    public function rows(): array
    {
        $rows = $this->query(
            'SELECT u.id, u.employee_id, u.email, u.role_id, u.status, u.last_login_at, u.created_at,
                    e.name, e.avatar_url, d.name AS department
             FROM users u
             JOIN employees e ON e.id = u.employee_id
             LEFT JOIN departments d ON d.id = e.department_id
             ORDER BY u.id'
        );
        return array_map($this->shapeAccount(...), $rows);
    }

    public function find(string $id): ?array
    {
        $r = $this->one(
            'SELECT u.id, u.employee_id, u.email, u.role_id, u.status, u.last_login_at, u.created_at,
                    e.name, e.avatar_url, d.name AS department
             FROM users u
             JOIN employees e ON e.id = u.employee_id
             LEFT JOIN departments d ON d.id = e.department_id
             WHERE u.id = ?',
            [$id]
        );
        return $r ? $this->shapeAccount($r) : null;
    }

    public function availableEmployees(?string $roleId = null): array
    {
        // Role is accepted for dynamic filtering (role decides portal access, independent of department).
        // Return only active employees who do not already have a system account.
        $rows = $this->query(
            "SELECT e.id, e.name, e.email
             FROM employees e
             LEFT JOIN users u ON u.employee_id = e.id
             WHERE e.status = 'active' AND u.id IS NULL
             ORDER BY e.name, e.id"
        );
        return array_map(static fn (array $r): array => [
            'id' => (string) $r['id'],
            'name' => (string) $r['name'],
            'email' => (string) $r['email'],
        ], $rows);
    }

    public function employee(string $id): ?array
    {
        $r = $this->one('SELECT id, name, email, status FROM employees WHERE id = ?', [$id]);
        return $r ? [
            'id' => (string) $r['id'], 'name' => (string) $r['name'], 'email' => (string) $r['email'], 'status' => (string) $r['status'],
        ] : null;
    }

    public function emailTaken(string $email, ?string $exceptId): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?', [$email, $exceptId ?? '']) > 0;
    }

    public function hasAccountForEmployee(string $employeeId): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM users WHERE employee_id = ?', [$employeeId]) > 0;
    }

    public function activeAdminCount(?string $exceptId = null): int
    {
        return (int) $this->scalar(
            "SELECT COUNT(*) FROM users WHERE role_id = 'admin' AND status = 'Active' AND id <> ?",
            [$exceptId ?? '']
        );
    }

    public function insertAccount(string $id, string $employeeId, string $email, string $roleId, string $status, string $createdAt, ?string $passwordHash = null): void
    {
        $this->run(
            'INSERT INTO users (id, employee_id, email, role_id, status, password_hash, last_login_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, NULL, ?)',
            [$id, $employeeId, $email, $roleId, $status, $passwordHash, $createdAt]
        );
    }

    public function updateAccount(string $id, string $email, string $roleId): void
    {
        $this->run('UPDATE users SET email = ?, role_id = ? WHERE id = ?', [$email, $roleId, $id]);
    }

    public function setRole(string $id, string $roleId): void
    {
        $this->run('UPDATE users SET role_id = ? WHERE id = ?', [$roleId, $id]);
    }

    public function setStatus(string $id, string $status): void
    {
        $this->run('UPDATE users SET status = ? WHERE id = ?', [$status, $id]);
    }

    /** @param array<string,mixed> $r @return array{id:string,employeeId:string,name:string,email:string,roleId:string,status:string,department:string,lastLogin:string,createdAt:string,avatarUrl:?string} */
    private function shapeAccount(array $r): array
    {
        return [
            'id' => (string) $r['id'], 'employeeId' => (string) $r['employee_id'], 'name' => (string) $r['name'], 'email' => (string) $r['email'],
            'roleId' => (string) $r['role_id'], 'status' => (string) $r['status'],
            'department' => $r['department'] !== null ? (string) $r['department'] : '—',
            'lastLogin' => (string) ($r['last_login_at'] ?? ''), 'createdAt' => (string) ($r['created_at'] ?? ''),
            'avatarUrl' => isset($r['avatar_url']) && $r['avatar_url'] !== null && trim((string) $r['avatar_url']) !== '' ? trim((string) $r['avatar_url']) : null,
        ];
    }
}
