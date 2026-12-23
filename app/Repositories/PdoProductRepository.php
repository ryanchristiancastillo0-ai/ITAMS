<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\ProductRepositoryInterface;

final class PdoProductRepository extends PdoRepository implements ProductRepositoryInterface
{
    private const COLUMNS = 'id, name, brand, model_number, category_id, tracking, unit, unit_cost, warranty_months, min_stock, specs, data_bearing, is_active, image_url';

    public function rows(): array
    {
        $rows = $this->query(
            'SELECT p.id, p.name, p.brand, p.model_number, p.category_id, p.tracking, p.unit, p.unit_cost, p.warranty_months, p.min_stock, p.specs, p.data_bearing, p.is_active, p.image_url,
                c.name AS category_name,
                (SELECT COUNT(*) FROM assets a WHERE a.product_id = p.id) AS asset_count,
                (SELECT COALESCE(SUM(b.qty), 0) FROM supply_balances b WHERE b.product_id = p.id) AS supply_qty,
                (SELECT COUNT(*) FROM stock_movements m WHERE m.product_id = p.id) AS movements
             FROM products p LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.id'
        );
        return array_map(function (array $r): array {
            $raw = $this->shape($r);
            $individual = $raw['tracking'] === 'individual';
            return [
                'id' => $raw['id'], 'name' => $raw['name'], 'brand' => $raw['brand'], 'modelNumber' => $raw['modelNumber'],
                'category' => (string) $r['category_name'], 'categoryId' => $raw['categoryId'],
                'tracking' => $individual ? 'Individual' : 'Quantity', 'unit' => $raw['unit'], 'dataBearing' => $raw['dataBearing'], 'active' => $raw['active'],
                'imageUrl' => $raw['imageUrl'],
                'onHand' => $individual ? (int) $r['asset_count'] : (int) $r['supply_qty'],
                'locked' => (int) $r['asset_count'] > 0 || (int) $r['movements'] > 0,
                'raw' => $raw,
            ];
        }, $rows);
    }

    public function find(string $id): ?array
    {
        $r = $this->one('SELECT ' . self::COLUMNS . ' FROM products WHERE id = ?', [$id]);
        return $r ? $this->shape($r) : null;
    }

    public function snapshot(): array
    {
        return array_map($this->shape(...), $this->query('SELECT ' . self::COLUMNS . ' FROM products ORDER BY id'));
    }

    public function nameTaken(string $name, ?string $exceptId): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM products WHERE LOWER(name) = LOWER(?) AND id <> ?', [$name, $exceptId ?? '']) > 0;
    }

    public function hasHistory(string $id): bool
    {
        return (int) $this->scalar('SELECT (SELECT COUNT(*) FROM assets WHERE product_id = ?) + (SELECT COUNT(*) FROM stock_movements WHERE product_id = ?)', [$id, $id]) > 0;
    }

    public function insert(string $id, array $d): void
    {
        $this->run(
            'INSERT INTO products (id, name, brand, model_number, category_id, tracking, unit, unit_cost, warranty_months, min_stock, specs, data_bearing, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
            [$id, ...$this->values($d)]
        );
    }

    public function update(string $id, array $d): void
    {
        $this->run(
            'UPDATE products SET name = ?, brand = ?, model_number = ?, category_id = ?, tracking = ?, unit = ?, unit_cost = ?, warranty_months = ?, min_stock = ?, specs = ?, data_bearing = ? WHERE id = ?',
            [...$this->values($d), $id]
        );
    }

    public function setActive(string $id, bool $active): void
    {
        $this->run('UPDATE products SET is_active = ? WHERE id = ?', [$active ? 1 : 0, $id]);
    }

    /** @param array<string,mixed> $d @return list<mixed> */
    private function values(array $d): array
    {
        return [
            $d['name'], $d['brand'] === '' ? null : $d['brand'], $d['modelNumber'] === '' ? null : $d['modelNumber'], $d['categoryId'], $d['tracking'], $d['unit'],
            $d['unitCost'], $d['warrantyMonths'], $d['minStock'], json_encode($d['specs'] === [] ? new \stdClass() : $d['specs'], JSON_UNESCAPED_UNICODE), $d['dataBearing'] ? 1 : 0,
        ];
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function shape(array $r): array
    {
        $specs = is_string($r['specs'] ?? null) ? json_decode($r['specs'], true) : ($r['specs'] ?? []);
        return [
            'id' => (string) $r['id'], 'name' => (string) $r['name'], 'brand' => (string) ($r['brand'] ?? ''), 'modelNumber' => (string) ($r['model_number'] ?? ''),
            'categoryId' => (string) $r['category_id'], 'tracking' => (string) $r['tracking'], 'unit' => (string) $r['unit'],
            'unitCost' => (float) $r['unit_cost'], 'warrantyMonths' => (int) $r['warranty_months'], 'minStock' => (int) $r['min_stock'],
            'specs' => is_array($specs) && $specs !== [] ? $specs : (object) [], 'dataBearing' => (bool) (int) $r['data_bearing'], 'active' => (bool) (int) $r['is_active'],
            'imageUrl' => trim((string) ($r['image_url'] ?? '')) !== '' ? (string) $r['image_url'] : null,
        ];
    }
}
