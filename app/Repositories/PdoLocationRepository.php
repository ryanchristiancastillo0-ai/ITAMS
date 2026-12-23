<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\LocationRepositoryInterface;
use PDOException;

final class PdoLocationRepository extends PdoRepository implements LocationRepositoryInterface
{
    public function all(): array
    {
        $rows = $this->query(
            'SELECT l.id, l.name, l.type, l.parent_id,
                (SELECT COUNT(*) FROM assets a WHERE a.location_id = l.id) AS assets,
                (SELECT COALESCE(SUM(b.qty), 0) FROM supply_balances b WHERE b.location_id = l.id) AS supply_units
             FROM locations l ORDER BY l.id'
        );
        $names = [];
        foreach ($this->query('SELECT floor_id, name FROM departments WHERE floor_id IS NOT NULL ORDER BY id') as $d) {
            $names[(string) $d['floor_id']][] = (string) $d['name'];
        }
        return array_map(static fn (array $r): array => [
            'id' => (string) $r['id'], 'name' => (string) $r['name'], 'type' => (string) $r['type'],
            'parentId' => $r['parent_id'] !== null ? (string) $r['parent_id'] : null,
            'assets' => (int) $r['assets'], 'supplyUnits' => (int) $r['supply_units'], 'departments' => $names[(string) $r['id']] ?? [],
        ], $rows);
    }

    public function find(string $id): ?array
    {
        $r = $this->one('SELECT id, name, type, parent_id FROM locations WHERE id = ?', [$id]);
        return $r ? $this->shape($r) : null;
    }

    public function snapshot(): array
    {
        return array_map($this->shape(...), $this->query('SELECT id, name, type, parent_id FROM locations ORDER BY id'));
    }

    public function nameTaken(string $name, ?string $exceptId): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM locations WHERE LOWER(name) = LOWER(?) AND id <> ?', [$name, $exceptId ?? '']) > 0;
    }

    public function insert(string $id, string $name, string $type, ?string $parentId): void
    {
        $this->run('INSERT INTO locations (id, name, type, parent_id) VALUES (?, ?, ?, ?)', [$id, $name, $type, $parentId]);
    }

    public function update(string $id, string $name, string $type, ?string $parentId): void
    {
        $this->run('UPDATE locations SET name = ?, type = ?, parent_id = ? WHERE id = ?', [$name, $type, $parentId, $id]);
    }

    public function supplyUnits(string $id): int
    {
        return (int) $this->scalar('SELECT COALESCE(SUM(qty), 0) FROM supply_balances WHERE location_id = ?', [$id]);
    }

    public function childCount(string $id): int
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM locations WHERE parent_id = ?', [$id]);
    }

    public function delete(string $id): bool
    {
        try {
            $this->run('DELETE FROM locations WHERE id = ?', [$id]);
            return true;
        } catch (PDOException $e) {
            if (($e->errorInfo[0] ?? $e->getCode()) === '23000') {
                return false; // a foreign key still points here: stock, assets, receipts or departments use it
            }
            throw $e;
        }
    }

    /** @param array<string,mixed> $r @return array{id:string,name:string,type:string,parentId:?string} */
    private function shape(array $r): array
    {
        return ['id' => (string) $r['id'], 'name' => (string) $r['name'], 'type' => (string) $r['type'], 'parentId' => $r['parent_id'] !== null ? (string) $r['parent_id'] : null];
    }
}
