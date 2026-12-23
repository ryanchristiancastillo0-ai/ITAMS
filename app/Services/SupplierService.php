<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\SupplierRepositoryInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\NotFoundException;
use Itams\Support\Errors;
use Itams\Support\Text;

final class SupplierService
{
    public function __construct(
        private readonly SupplierRepositoryInterface $suppliers,
        private readonly AuthorizerInterface $auth,
        private readonly TransactionManagerInterface $tx,
        private readonly IdGeneratorInterface $ids,
        private readonly AuditLoggerInterface $audit,
    ) {
    }

    /** @return list<array<string,mixed>> */
    public function list(): array
    {
        return $this->suppliers->rows();
    }

    /** @param array<string,mixed> $v @return string the supplier id */
    public function save(array $v, ?string $id = null): string
    {
        $this->auth->authorize('suppliers.manage');
        return $this->tx->run(function () use ($v, $id): string {
            $data = [
                'name' => Text::clean($v['name'] ?? ''), 'contactPerson' => Text::clean($v['contactPerson'] ?? ''),
                'email' => mb_strtolower(trim((string) ($v['email'] ?? ''))), 'phone' => Text::clean($v['phone'] ?? ''),
            ];
            $current = $id !== null ? ($this->suppliers->find($id) ?? throw new NotFoundException('Supplier not found.')) : null;

            $errs = new Errors();
            if (mb_strlen($data['name']) < 2 || mb_strlen($data['name']) > 120) {
                $errs->add('name', 'Enter a name between 2 and 120 characters.');
            } elseif ($this->suppliers->nameTaken($data['name'], $id)) {
                $errs->add('name', 'A supplier with this name already exists.');
            }
            if ($data['email'] !== '' && !filter_var($data['email'], FILTER_VALIDATE_EMAIL)) {
                $errs->add('email', 'Enter a valid e-mail address.');
            }
            if (mb_strlen($data['phone']) > 30) {
                $errs->add('phone', 'Use 30 characters or fewer.');
            }
            if (mb_strlen($data['contactPerson']) > 100) {
                $errs->add('contactPerson', 'Use 100 characters or fewer.');
            }
            $errs->throwIfAny();

            if ($current !== null) {
                $this->suppliers->update($current['id'], $data);
                $this->audit->record('Supplier updated', 'Suppliers', $current['id'] . ' · ' . $data['name'],
                    ['name' => $current['name'], 'contactPerson' => $current['contactPerson'], 'email' => $current['email'], 'phone' => $current['phone']], $data);
                return $current['id'];
            }
            $newId = $this->ids->next('suppliers', 'SUP-', 2);
            $this->suppliers->insert($newId, $data);
            $this->audit->record('Supplier created', 'Suppliers', $newId . ' · ' . $data['name'], null, $data);
            return $newId;
        });
    }

    public function setActive(string $id, bool $active): void
    {
        $this->auth->authorize('suppliers.manage');
        $this->tx->run(function () use ($id, $active): void {
            $s = $this->suppliers->find($id) ?? throw new NotFoundException('Supplier not found.');
            if ($s['active'] === $active) {
                return;
            }
            $this->suppliers->setActive($id, $active);
            $this->audit->record($active ? 'Supplier activated' : 'Supplier deactivated', 'Suppliers', $id . ' · ' . $s['name'], ['active' => !$active], ['active' => $active]);
        });
    }
}
