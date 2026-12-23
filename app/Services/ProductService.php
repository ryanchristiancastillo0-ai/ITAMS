<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\CategoryRepositoryInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\ProductRepositoryInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\NotFoundException;
use Itams\Support\Errors;
use Itams\Support\Text;

final class ProductService
{
    public function __construct(
        private readonly ProductRepositoryInterface $products,
        private readonly CategoryRepositoryInterface $categories,
        private readonly AuthorizerInterface $auth,
        private readonly TransactionManagerInterface $tx,
        private readonly IdGeneratorInterface $ids,
        private readonly AuditLoggerInterface $audit,
    ) {
    }

    /** @return list<array<string,mixed>> */
    public function list(): array
    {
        return $this->products->rows();
    }

    /** @return array{categories:list<array<string,mixed>>} */
    public function formData(): array
    {
        return ['categories' => $this->categories->snapshot()];
    }

    /** @param array<string,mixed> $v @return string the product id */
    public function save(array $v, ?string $id = null): string
    {
        $this->auth->authorize('products.manage');
        return $this->tx->run(function () use ($v, $id): string {
            $name = Text::clean($v['name'] ?? '');
            $current = $id !== null ? ($this->products->find($id) ?? throw new NotFoundException('Product not found.')) : null;
            $cat = $this->categories->find((string) ($v['categoryId'] ?? ''));

            $errs = new Errors();
            if (mb_strlen($name) < 2 || mb_strlen($name) > 150) {
                $errs->add('name', 'Enter a name between 2 and 150 characters.');
            } elseif ($this->products->nameTaken($name, $id)) {
                $errs->add('name', 'A product with this name already exists.');
            }
            if ($cat === null) {
                $errs->add('categoryId', 'Choose a category.');
            } elseif (!$cat['active'] && !($current !== null && $current['categoryId'] === $cat['id'])) {
                $errs->add('categoryId', 'This category is inactive.');
            }
            $tracking = $cat['tracking'] ?? '';
            if ($current !== null && $cat !== null && $current['tracking'] !== $tracking && $this->products->hasHistory($current['id'])) {
                $errs->add('categoryId', 'This product already has inventory, so its tracking type cannot change. Pick a ' . $current['tracking'] . '-tracked category.');
            }
            $unitCost = is_numeric($v['unitCost'] ?? 0) ? (float) ($v['unitCost'] ?? 0) : -1.0;
            if ($unitCost < 0) {
                $errs->add('unitCost', 'Enter a cost of zero or more.');
            }
            $minStock = is_numeric($v['minStock'] ?? 0) ? (int) ($v['minStock'] ?? 0) : -1;
            $warranty = is_numeric($v['warrantyMonths'] ?? 0) ? (int) ($v['warrantyMonths'] ?? 0) : -1;
            if ($minStock < 0) {
                $errs->add('minStock', 'Enter a minimum of zero or more.');
            }
            if ($warranty < 0 || $warranty > 600) {
                $errs->add('warrantyMonths', 'Enter a warranty between 0 and 600 months.');
            }
            $errs->throwIfAny();

            $individual = $tracking === 'individual';
            $specs = is_array($v['specs'] ?? null) ? $v['specs'] : [];
            $data = [
                'name' => $name, 'brand' => Text::clean($v['brand'] ?? ''), 'modelNumber' => Text::clean($v['modelNumber'] ?? ''),
                'categoryId' => $cat['id'], 'tracking' => $tracking, 'unit' => $individual ? 'Unit' : (Text::clean($v['unit'] ?? '') ?: 'Unit'),
                'unitCost' => $unitCost, 'warrantyMonths' => $individual ? $warranty : 0, 'minStock' => $individual ? 0 : $minStock,
                'specs' => $individual ? $specs : [], 'dataBearing' => $individual && !empty($v['dataBearing']),
            ];
            if ($current !== null) {
                $this->products->update($current['id'], $data);
                $this->audit->record('Product updated', 'Product Models', $current['id'] . ' · ' . $name,
                    ['name' => $current['name'], 'brand' => $current['brand'], 'category' => $current['categoryId'], 'unitCost' => $current['unitCost'], 'minStock' => $current['minStock']],
                    ['name' => $name, 'brand' => $data['brand'], 'category' => $data['categoryId'], 'unitCost' => $unitCost, 'minStock' => $data['minStock']]);
                return $current['id'];
            }
            $newId = $this->ids->next('products', 'PRD-', 3);
            $this->products->insert($newId, $data);
            $this->audit->record('Product created', 'Product Models', $newId . ' · ' . $name, null, ['name' => $name, 'category' => $data['categoryId'], 'tracking' => $tracking]);
            return $newId;
        });
    }

    public function setActive(string $id, bool $active): void
    {
        $this->auth->authorize('products.manage');
        $this->tx->run(function () use ($id, $active): void {
            $p = $this->products->find($id) ?? throw new NotFoundException('Product not found.');
            if ($p['active'] === $active) {
                return;
            }
            $this->products->setActive($id, $active);
            $this->audit->record($active ? 'Product activated' : 'Product deactivated', 'Product Models', $id . ' · ' . $p['name'], ['active' => !$active], ['active' => $active]);
        });
    }
}
