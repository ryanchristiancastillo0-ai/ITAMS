<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\DepartmentRepositoryInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\NotFoundException;
use Itams\Exceptions\RuleViolationException;
use Itams\Support\Errors;
use Itams\Support\Text;

final class DepartmentService
{
    public function __construct(
        private readonly DepartmentRepositoryInterface $departments,
        private readonly AuthorizerInterface $auth,
        private readonly TransactionManagerInterface $tx,
        private readonly IdGeneratorInterface $ids,
        private readonly AuditLoggerInterface $audit,
    ) {
    }

    /** @return list<array<string,mixed>> */
    public function list(): array
    {
        return $this->departments->rows();
    }

    /** @return array{floors:list<array{id:string,name:string}>} */
    public function formData(): array
    {
        return ['floors' => $this->departments->floors()];
    }

    /** @param array<string,mixed> $v @return string the department id */
    public function save(array $v, ?string $id = null): string
    {
        $this->auth->authorize('departments.manage');
        return $this->tx->run(function () use ($v, $id): string {
            $name = Text::clean($v['name'] ?? '');
            $floorId = trim((string) ($v['floorId'] ?? ''));
            $current = $id !== null ? ($this->departments->find($id) ?? throw new NotFoundException('Department not found.')) : null;

            $errs = new Errors();
            if (mb_strlen($name) < 2) {
                $errs->add('name', 'Enter the department name.');
            } elseif (mb_strlen($name) > 100) {
                $errs->add('name', 'Use 100 characters or fewer.');
            } elseif ($this->departments->nameTaken($name, $id)) {
                $errs->add('name', 'A department with this name already exists.');
            }
            if ($floorId !== '' && !$this->departments->floorExists($floorId)) {
                $errs->add('floorId', 'Choose a floor.');
            }
            $errs->throwIfAny();

            if ($current !== null) {
                $floor = $floorId !== '' ? $floorId : $current['floorId']; // an empty choice keeps the current floor
                $this->departments->update($current['id'], $name, $floor);
                $this->audit->record('Department updated', 'Departments', $current['id'] . ' · ' . $name,
                    ['name' => $current['name'], 'floor' => $current['floorId']], ['name' => $name, 'floor' => $floor]);
                return $current['id'];
            }
            $newId = $this->ids->next('departments', 'DEP-', 2);
            $this->departments->insert($newId, $name, $floorId);
            $this->audit->record('Department added', 'Departments', $newId . ' · ' . $name);
            return $newId;
        });
    }

    public function setActive(string $id, bool $active): void
    {
        $this->auth->authorize('departments.manage');
        $this->tx->run(function () use ($id, $active): void {
            $dept = $this->departments->find($id) ?? throw new NotFoundException('Department not found.');
            if (!$active) {
                $n = $this->departments->activeEmployeeCount($id);
                if ($n > 0) {
                    throw new RuleViolationException($dept['name'] . ' still has ' . Text::plural($n, 'active employee') . '. Move or deactivate them first.');
                }
                $shared = $this->departments->sharedItemCount($id);
                if ($shared > 0) {
                    throw new RuleViolationException($dept['name'] . ' still holds ' . Text::plural($shared, 'shared item') . '. Return or transfer them first.');
                }
            }
            $this->departments->setActive($id, $active);
            $this->audit->record($active ? 'Department activated' : 'Department deactivated', 'Departments', $id . ' · ' . $dept['name'], null, ['active' => $active]);
        });
    }
}
