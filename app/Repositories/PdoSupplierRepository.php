<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\SupplierRepositoryInterface;

final class PdoSupplierRepository extends PdoRepository implements SupplierRepositoryInterface
{
    public function rows(): array
    {
        $rows = $this->query(
            'SELECT s.id, s.name, s.contact_person, s.email, s.phone, s.is_active,
                (SELECT COUNT(*) FROM assets a WHERE a.supplier_id = s.id) AS units
             FROM suppliers s ORDER BY s.id'
        );
        return array_map(function (array $r): array {
            $raw = $this->shape($r);
            return $raw + ['contactPerson' => $raw['contactPerson'], 'units' => (int) $r['units'], 'raw' => $raw];
        }, $rows);
    }

    public function find(string $id): ?array
    {
        $r = $this->one('SELECT id, name, contact_person, email, phone, is_active FROM suppliers WHERE id = ?', [$id]);
        return $r ? $this->shape($r) : null;
    }

    public function snapshot(): array
    {
        return array_map($this->shape(...), $this->query('SELECT id, name, contact_person, email, phone, is_active FROM suppliers ORDER BY id'));
    }

    public function nameTaken(string $name, ?string $exceptId): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM suppliers WHERE LOWER(name) = LOWER(?) AND id <> ?', [$name, $exceptId ?? '']) > 0;
    }

    public function insert(string $id, array $data): void
    {
        $this->run(
            'INSERT INTO suppliers (id, name, contact_person, email, phone, is_active) VALUES (?, ?, ?, ?, ?, 1)',
            [$id, $data['name'], $this->nullable($data['contactPerson']), $this->nullable($data['email']), $this->nullable($data['phone'])]
        );
    }

    public function update(string $id, array $data): void
    {
        $this->run(
            'UPDATE suppliers SET name = ?, contact_person = ?, email = ?, phone = ? WHERE id = ?',
            [$data['name'], $this->nullable($data['contactPerson']), $this->nullable($data['email']), $this->nullable($data['phone']), $id]
        );
    }

    public function setActive(string $id, bool $active): void
    {
        $this->run('UPDATE suppliers SET is_active = ? WHERE id = ?', [$active ? 1 : 0, $id]);
    }

    private function nullable(string $v): ?string
    {
        return $v === '' ? null : $v;
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function shape(array $r): array
    {
        return [
            'id' => (string) $r['id'], 'name' => (string) $r['name'], 'contactPerson' => (string) ($r['contact_person'] ?? ''),
            'email' => (string) ($r['email'] ?? ''), 'phone' => (string) ($r['phone'] ?? ''), 'active' => (bool) (int) $r['is_active'],
        ];
    }
}
