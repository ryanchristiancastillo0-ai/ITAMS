<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\DepartmentRepositoryInterface;

final class PdoDepartmentRepository extends PdoRepository implements DepartmentRepositoryInterface
{
    public function rows(): array
    {
        $rows = $this->query(
            "SELECT d.id, d.name, d.is_active, d.floor_id, f.name AS floor_name,
                (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id AND e.status = 'active') AS employees,
                (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id) AS total_employees,
                (SELECT COUNT(*) FROM assets a WHERE a.department_id = d.id AND a.status <> 'Retired') AS assets,
                (SELECT COUNT(*) FROM assignments x WHERE x.status = 'active' AND (
                    (x.holder_type = 'department' AND x.holder_id = d.id)
                    OR (x.holder_type = 'employee' AND x.holder_id IN (SELECT id FROM employees WHERE department_id = d.id)))) AS held,
                (SELECT COUNT(*) FROM assignments x WHERE x.status = 'active' AND x.holder_type = 'department' AND x.holder_id = d.id) AS shared
             FROM departments d LEFT JOIN locations f ON f.id = d.floor_id
             ORDER BY d.id"
        );
        return array_map(static fn (array $r): array => [
            'id' => (string) $r['id'], 'name' => (string) $r['name'], 'active' => (bool) (int) $r['is_active'],
            'status' => (int) $r['is_active'] ? 'Active' : 'Inactive',
            'floorId' => (string) ($r['floor_id'] ?? ''), 'floor' => $r['floor_name'] !== null ? (string) $r['floor_name'] : '—',
            'employees' => (int) $r['employees'], 'totalEmployees' => (int) $r['total_employees'],
            'assets' => (int) $r['assets'], 'held' => (int) $r['held'], 'shared' => (int) $r['shared'],
        ], $rows);
    }

    public function floors(): array
    {
        return array_map(
            static fn (array $r): array => ['id' => (string) $r['id'], 'name' => (string) $r['name']],
            $this->query("SELECT id, name FROM locations WHERE type = 'Floor' ORDER BY id")
        );
    }

    public function find(string $id): ?array
    {
        $r = $this->one('SELECT id, name, is_active, floor_id FROM departments WHERE id = ?', [$id]);
        return $r ? $this->shape($r) : null;
    }

    public function snapshot(): array
    {
        return array_map($this->shape(...), $this->query('SELECT id, name, is_active, floor_id FROM departments ORDER BY id'));
    }

    public function nameTaken(string $name, ?string $exceptId): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM departments WHERE LOWER(name) = LOWER(?) AND id <> ?', [$name, $exceptId ?? '']) > 0;
    }

    public function floorExists(string $id): bool
    {
        return (int) $this->scalar("SELECT COUNT(*) FROM locations WHERE id = ? AND type = 'Floor'", [$id]) > 0;
    }

    public function insert(string $id, string $name, string $floorId): void
    {
        $this->run('INSERT INTO departments (id, name, floor_id, is_active) VALUES (?, ?, ?, 1)', [$id, $name, $floorId === '' ? null : $floorId]);
    }

    public function update(string $id, string $name, string $floorId): void
    {
        $this->run('UPDATE departments SET name = ?, floor_id = ? WHERE id = ?', [$name, $floorId === '' ? null : $floorId, $id]);
    }

    public function setActive(string $id, bool $active): void
    {
        $this->run('UPDATE departments SET is_active = ? WHERE id = ?', [$active ? 1 : 0, $id]);
    }

    public function activeEmployeeCount(string $id): int
    {
        return (int) $this->scalar("SELECT COUNT(*) FROM employees WHERE department_id = ? AND status = 'active'", [$id]);
    }

    public function sharedItemCount(string $id): int
    {
        return (int) $this->scalar("SELECT COUNT(*) FROM assignments WHERE status = 'active' AND holder_type = 'department' AND holder_id = ?", [$id]);
    }

    /** @param array<string,mixed> $r @return array{id:string,name:string,active:bool,floorId:string} */
    private function shape(array $r): array
    {
        return ['id' => (string) $r['id'], 'name' => (string) $r['name'], 'active' => (bool) (int) $r['is_active'], 'floorId' => (string) ($r['floor_id'] ?? '')];
    }
}
