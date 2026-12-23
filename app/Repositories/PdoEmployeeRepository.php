<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\EmployeeRepositoryInterface;

final class PdoEmployeeRepository extends PdoRepository implements EmployeeRepositoryInterface
{
    public function rows(): array
    {
        $rows = $this->query(
            "SELECT e.id, e.name, e.position, e.email, e.avatar_url, e.department_id, d.name AS department, e.hire_date, e.status,
                (SELECT COUNT(*) FROM assignments a WHERE a.status = 'active' AND a.holder_type = 'employee' AND a.holder_id = e.id) AS held,
                (SELECT COUNT(*) FROM assignments a WHERE a.status = 'active' AND a.holder_type = 'department' AND a.contact_id = e.id) AS contact_for,
                (SELECT MIN(c.id) FROM clearances c WHERE c.employee_id = e.id AND c.status IN ('Pending', 'In Progress')) AS clearance
             FROM employees e LEFT JOIN departments d ON d.id = e.department_id ORDER BY e.id"
        );
        return array_map(static fn (array $r): array => [
            'id' => (string) $r['id'], 'name' => (string) $r['name'], 'position' => (string) $r['position'], 'email' => (string) $r['email'],
            'avatarUrl' => $r['avatar_url'] !== null && trim((string) $r['avatar_url']) !== '' ? trim((string) $r['avatar_url']) : null,
            'departmentId' => (string) $r['department_id'], 'department' => $r['department'] !== null ? (string) $r['department'] : '—',
            'hireDate' => (string) $r['hire_date'], 'status' => $r['status'] === 'active' ? 'Active' : 'Inactive', 'active' => $r['status'] === 'active',
            'held' => (int) $r['held'], 'contactFor' => (int) $r['contact_for'], 'clearance' => (string) ($r['clearance'] ?? ''),
        ], $rows);
    }

    public function find(string $id): ?array
    {
        $r = $this->one('SELECT id, name, department_id, position, email, avatar_url, status, hire_date FROM employees WHERE id = ?', [$id]);
        return $r ? $this->shape($r) : null;
    }

    public function snapshot(): array
    {
        return array_map($this->shape(...), $this->query('SELECT id, name, department_id, position, email, avatar_url, status, hire_date FROM employees ORDER BY id'));
    }

    public function emailTaken(string $email, ?string $exceptId): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM employees WHERE LOWER(email) = LOWER(?) AND id <> ?', [$email, $exceptId ?? '']) > 0;
    }

    public function department(string $id): ?array
    {
        $r = $this->one('SELECT is_active FROM departments WHERE id = ?', [$id]);
        return $r ? ['active' => (bool) (int) $r['is_active']] : null;
    }

    public function insert(string $id, array $d): void
    {
        $this->run(
            "INSERT INTO employees (id, name, department_id, position, email, status, hire_date) VALUES (?, ?, ?, ?, ?, 'active', ?)",
            [$id, $d['name'], $d['departmentId'], $d['position'], $d['email'], $d['hireDate']]
        );
    }

    public function update(string $id, array $d): void
    {
        $this->run(
            'UPDATE employees SET name = ?, department_id = ?, position = ?, email = ?, hire_date = ? WHERE id = ?',
            [$d['name'], $d['departmentId'], $d['position'], $d['email'], $d['hireDate'], $id]
        );
    }

    public function setStatus(string $id, string $status): void
    {
        $this->run('UPDATE employees SET status = ? WHERE id = ?', [$status, $id]);
    }

    public function heldCount(string $id): int
    {
        return (int) $this->scalar("SELECT COUNT(*) FROM assignments WHERE status = 'active' AND holder_type = 'employee' AND holder_id = ?", [$id]);
    }

    public function contactCount(string $id): int
    {
        return (int) $this->scalar("SELECT COUNT(*) FROM assignments WHERE status = 'active' AND holder_type = 'department' AND contact_id = ?", [$id]);
    }

    public function heldAssignments(string $id): array
    {
        return $this->assignments("a.holder_type = 'employee' AND a.holder_id = ?", $id);
    }

    public function sharedAssignments(string $id): array
    {
        return $this->assignments("a.status = 'active' AND a.holder_type = 'department' AND a.contact_id = ?", $id);
    }

    public function clearances(string $id): array
    {
        return array_map(static fn (array $r): array => [
            'id' => (string) $r['id'], 'employeeId' => (string) $r['employee_id'], 'reason' => (string) $r['reason'],
            'lastDay' => (string) $r['last_day'], 'status' => (string) $r['status'],
        ], $this->query('SELECT id, employee_id, reason, last_day, status FROM clearances WHERE employee_id = ? ORDER BY last_day DESC', [$id]));
    }

    public function incidentCount(string $id): int
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM incidents WHERE reported_by = ?', [$id]);
    }

    /** @return list<array<string,mixed>> */
    private function assignments(string $where, string $param): array
    {
        return array_map(static fn (array $r): array => [
            'id' => (string) $r['id'], 'tag' => (string) $r['asset_id'], 'equipment' => (string) $r['equipment'], 'serial' => (string) $r['serial'],
            'kind' => $r['kind'] === 'loan' ? 'Loan' : 'Permanent', 'startDate' => (string) $r['start_date'], 'endDate' => (string) ($r['end_date'] ?? ''),
            'expectedReturn' => (string) ($r['expected_return'] ?? ''), 'status' => (string) $r['status'], 'acknowledged' => (bool) (int) $r['is_acknowledged'],
        ], $this->query(
            "SELECT a.id, a.asset_id, p.name AS equipment, s.serial, a.kind, a.start_date, a.end_date, a.expected_return, a.status, a.is_acknowledged
             FROM assignments a JOIN assets s ON s.id = a.asset_id JOIN products p ON p.id = s.product_id
             WHERE $where ORDER BY a.start_date DESC, a.id DESC",
            [$param]
        ));
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function shape(array $r): array
    {
        return [
            'id' => (string) $r['id'], 'name' => (string) $r['name'], 'departmentId' => (string) $r['department_id'], 'position' => (string) $r['position'],
            'email' => (string) $r['email'], 'status' => (string) $r['status'], 'hireDate' => (string) $r['hire_date'],
            'avatarUrl' => isset($r['avatar_url']) && $r['avatar_url'] !== null && trim((string) $r['avatar_url']) !== '' ? trim((string) $r['avatar_url']) : null,
        ];
    }
}
