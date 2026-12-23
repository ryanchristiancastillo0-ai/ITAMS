<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\CategoryRepositoryInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\NotFoundException;
use Itams\Exceptions\RuleViolationException;
use Itams\Exceptions\ValidationException;
use Itams\Support\Errors;
use Itams\Support\Text;

final class CategoryService
{
    public function __construct(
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
        return $this->categories->rows();
    }

    /** @param array<string,mixed> $v @return string the category id */
    public function save(array $v, ?string $id = null): string
    {
        $this->auth->authorize('products.manage');
        return $this->tx->run(function () use ($v, $id): string {
            $name = Text::clean($v['name'] ?? '');
            $tracking = (string) ($v['tracking'] ?? '');
            $current = $id !== null ? ($this->categories->find($id) ?? throw new NotFoundException('Category not found.')) : null;

            $errs = new Errors();
            if (mb_strlen($name) < 2 || mb_strlen($name) > 100) {
                $errs->add('name', 'Enter a name between 2 and 100 characters.');
            } elseif ($this->categories->nameTaken($name, $id)) {
                $errs->add('name', 'A category with this name already exists.');
            }
            if (!in_array($tracking, ['individual', 'quantity'], true)) {
                $errs->add('tracking', 'Choose how items in this category are tracked.');
            } elseif ($current !== null && $current['tracking'] !== $tracking && $this->categories->productCount($current['id']) > 0) {
                $errs->add('tracking', 'Its products already use this tracking type. Move them to another category first.');
            }
            $errs->throwIfAny();

            if ($current !== null) {
                $this->categories->update($current['id'], $name, $tracking);
                $this->audit->record('Category updated', 'Categories', $current['id'] . ' · ' . $name,
                    ['name' => $current['name'], 'tracking' => $current['tracking']], ['name' => $name, 'tracking' => $tracking]);
                return $current['id'];
            }
            $newId = $this->ids->next('categories', 'CAT-', 2);
            $this->categories->insert($newId, $name, $tracking);
            $this->audit->record('Category created', 'Categories', $newId . ' · ' . $name, null, ['name' => $name, 'tracking' => $tracking]);
            return $newId;
        });
    }

    public function setActive(string $id, bool $active): void
    {
        $this->auth->authorize('products.manage');
        $this->tx->run(function () use ($id, $active): void {
            $cat = $this->categories->find($id) ?? throw new NotFoundException('Category not found.');
            if (!$active) {
                $n = $this->categories->activeProductCount($id);
                if ($n > 0) {
                    throw new RuleViolationException($n . ' active product' . ($n > 1 ? 's use' : ' uses') . ' this category. Deactivate or move them first.');
                }
            }
            if ($cat['active'] === $active) {
                return;
            }
            $this->categories->setActive($id, $active);
            $this->audit->record($active ? 'Category activated' : 'Category deactivated', 'Categories', $id . ' · ' . $cat['name'], ['active' => !$active], ['active' => $active]);
        });
    }
}
