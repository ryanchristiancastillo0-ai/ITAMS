<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\CategoryRepositoryInterface;

final class PdoCategoryRepository extends PdoRepository implements CategoryRepositoryInterface
{
    public function rows(): array
    {
        $rows = $this->query(
            'SELECT c.id, c.name, c.tracking, c.is_active,
                (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS products,
                (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS active_products
             FROM categories c ORDER BY c.id'
        );
        return array_map(static fn (array $r): array => [
            'id' => (string) $r['id'], 'name' => (string) $r['name'],
            'tracking' => $r['tracking'] === 'individual' ? 'Individual' : 'Quantity', 'trackingRaw' => (string) $r['tracking'],
            'active' => (bool) (int) $r['is_active'], 'products' => (int) $r['products'], 'activeProducts' => (int) $r['active_products'],
        ], $rows);
    }

    public function find(string $id): ?array
    {
        $r = $this->one('SELECT id, name, tracking, is_active FROM categories WHERE id = ?', [$id]);
        return $r ? $this->shape($r) : null;
    }

    public function snapshot(): array
    {
        return array_map($this->shape(...), $this->query('SELECT id, name, tracking, is_active FROM categories ORDER BY id'));
    }

    public function nameTaken(string $name, ?string $exceptId): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM categories WHERE LOWER(name) = LOWER(?) AND id <> ?', [$name, $exceptId ?? '']) > 0;
    }

    public function insert(string $id, string $name, string $tracking): void
    {
        $this->run('INSERT INTO categories (id, name, tracking, is_active) VALUES (?, ?, ?, 1)', [$id, $name, $tracking]);
    }

    public function update(string $id, string $name, string $tracking): void
    {
        $this->run('UPDATE categories SET name = ?, tracking = ? WHERE id = ?', [$name, $tracking, $id]);
    }

    public function setActive(string $id, bool $active): void
    {
        $this->run('UPDATE categories SET is_active = ? WHERE id = ?', [$active ? 1 : 0, $id]);
    }

    public function productCount(string $id): int
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM products WHERE category_id = ?', [$id]);
    }

    public function activeProductCount(string $id): int
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM products WHERE category_id = ? AND is_active = 1', [$id]);
    }

    /** @param array<string,mixed> $r @return array{id:string,name:string,tracking:string,active:bool} */
    private function shape(array $r): array
    {
        return ['id' => (string) $r['id'], 'name' => (string) $r['name'], 'tracking' => (string) $r['tracking'], 'active' => (bool) (int) $r['is_active']];
    }
}
