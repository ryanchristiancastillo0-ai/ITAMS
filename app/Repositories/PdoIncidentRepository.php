<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\IncidentRepositoryInterface;

final class PdoIncidentRepository extends PdoRepository implements IncidentRepositoryInterface
{
    public function rows(): array
    {
        $rows = $this->query(
            "SELECT i.id, i.asset_id, i.reported_by, i.reported_at, i.type, i.severity, i.description, i.status,
                    i.assigned_to, i.resolution, i.resolved_at, i.repair_id,
                    a.serial, a.status AS asset_status, p.name AS product_name,
                    re.name AS reporter_name, te.name AS assignee_name
             FROM incidents i
             JOIN assets a ON a.id = i.asset_id
             JOIN products p ON p.id = a.product_id
             JOIN employees re ON re.id = i.reported_by
             LEFT JOIN employees te ON te.id = i.assigned_to
             ORDER BY i.reported_at DESC, i.id DESC"
        );
        return array_map($this->shape(...), $rows);
    }

    public function find(string $id): ?array
    {
        $r = $this->one(
            "SELECT i.id, i.asset_id, i.reported_by, i.reported_at, i.type, i.severity, i.description, i.status,
                    i.assigned_to, i.resolution, i.resolved_at, i.repair_id,
                    a.serial, a.status AS asset_status, a.location_id, p.name AS product_name,
                    re.name AS reporter_name, te.name AS assignee_name
             FROM incidents i
             JOIN assets a ON a.id = i.asset_id
             JOIN products p ON p.id = a.product_id
             JOIN employees re ON re.id = i.reported_by
             LEFT JOIN employees te ON te.id = i.assigned_to
             WHERE i.id = ?",
            [$id]
        );
        return $r ? $this->shape($r) : null;
    }

    public function asset(string $id): ?array
    {
        $r = $this->one('SELECT id, product_id, serial, status, location_id FROM assets WHERE id = ?', [$id]);
        if (!$r) { return null; }
        return [
            'id' => (string) $r['id'], 'productId' => (string) $r['product_id'], 'serial' => (string) ($r['serial'] ?? ''),
            'status' => (string) $r['status'], 'locationId' => $r['location_id'] !== null ? (string) $r['location_id'] : null,
        ];
    }

    public function employee(string $id): ?array
    {
        $r = $this->one('SELECT id, name, status FROM employees WHERE id = ?', [$id]);
        return $r ? ['id' => (string) $r['id'], 'name' => (string) $r['name'], 'status' => (string) $r['status']] : null;
    }

    public function activeEmployees(): array
    {
        $rows = $this->query("SELECT id, name FROM employees WHERE status = 'active' ORDER BY name, id");
        return array_map(static fn (array $r): array => ['id' => (string) $r['id'], 'name' => (string) $r['name']], $rows);
    }

    public function technicians(): array
    {
        $rows = $this->query(
            "SELECT e.id, e.name
             FROM employees e
             JOIN departments d ON d.id = e.department_id
             WHERE e.status = 'active' AND d.name = 'Information Technology'
             ORDER BY e.name, e.id"
        );
        return array_map(static fn (array $r): array => ['id' => (string) $r['id'], 'name' => (string) $r['name']], $rows);
    }

    public function reportableAssets(): array
    {
        $rows = $this->query(
            "SELECT a.id, a.status, p.name AS product_name
             FROM assets a
             JOIN products p ON p.id = a.product_id
             WHERE a.status <> 'Retired'
             ORDER BY a.id"
        );
        return array_map(static fn (array $r): array => [
            'id' => (string) $r['id'],
            'label' => (string) $r['id'] . ' · ' . (string) $r['product_name'] . ' · ' . (string) $r['status'],
            'status' => (string) $r['status'],
        ], $rows);
    }

    public function repair(string $id): ?array
    {
        $r = $this->one('SELECT id, status FROM repairs WHERE id = ?', [$id]);
        return $r ? ['id' => (string) $r['id'], 'status' => (string) $r['status']] : null;
    }

    public function activeAssignmentHolder(string $assetId): ?string
    {
        $v = $this->scalar("SELECT holder_id FROM assignments WHERE asset_id = ? AND status = 'active' AND holder_type = 'employee' LIMIT 1", [$assetId]);
        return is_string($v) && $v !== '' ? $v : null;
    }

    public function hasOpenLock(string $assetId): ?string
    {
        $repair = $this->scalar("SELECT id FROM repairs WHERE asset_id = ? AND status IN ('Requested','In Progress','Awaiting Parts') LIMIT 1", [$assetId]);
        if (is_string($repair) && $repair !== '') { return 'Open repair ' . $repair; }
        return null;
    }

    public function insert(string $id, array $data): void
    {
        $this->run(
            'INSERT INTO incidents (id, asset_id, reported_by, reported_at, type, severity, description, status, assigned_to, resolution, resolved_at, repair_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $id, $data['assetId'], $data['reportedBy'], $data['reportedAt'], $data['type'], $data['severity'], $data['description'],
                $data['status'], $data['assignedTo'] ?? null, $data['resolution'] ?? '', $data['resolvedAt'] ?? null, $data['repairId'] ?? null,
            ]
        );
    }

    public function update(string $id, array $data): void
    {
        $this->run(
            'UPDATE incidents SET status = ?, assigned_to = ?, resolution = ?, resolved_at = ?, repair_id = ? WHERE id = ?',
            [$data['status'], $data['assignedTo'] ?? null, $data['resolution'] ?? '', $data['resolvedAt'] ?? null, $data['repairId'] ?? null, $id]
        );
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function shape(array $r): array
    {
        return [
            'id' => (string) $r['id'],
            'assetId' => (string) $r['asset_id'],
            'tag' => (string) $r['asset_id'],
            'equipment' => (string) $r['product_name'],
            'serial' => (string) ($r['serial'] ?? ''),
            'type' => (string) $r['type'],
            'severity' => (string) $r['severity'],
            'description' => (string) $r['description'],
            'status' => (string) $r['status'],
            'reporter' => (string) $r['reporter_name'],
            'reportedBy' => (string) $r['reported_by'],
            'reportedAt' => (string) $r['reported_at'],
            'resolvedAt' => (string) ($r['resolved_at'] ?? ''),
            'assignee' => (string) ($r['assignee_name'] ?? ''),
            'assignedTo' => $r['assigned_to'] !== null ? (string) $r['assigned_to'] : '',
            'repairId' => $r['repair_id'] !== null ? (string) $r['repair_id'] : '',
            'open' => in_array((string) $r['status'], ['Open', 'In Progress'], true),
            'assetStatus' => (string) ($r['asset_status'] ?? ''),
            'locationId' => isset($r['location_id']) && $r['location_id'] !== null ? (string) $r['location_id'] : null,
        ];
    }
}
