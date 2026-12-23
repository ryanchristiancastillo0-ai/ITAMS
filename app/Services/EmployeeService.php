<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\EmployeeRepositoryInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\PasswordHasherInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Contracts\UserRepositoryInterface;
use Itams\Exceptions\NotFoundException;
use Itams\Exceptions\RuleViolationException;
use Itams\Support\Errors;
use Itams\Support\Text;

final class EmployeeService
{
    public function __construct(
        private readonly EmployeeRepositoryInterface $employees,
        private readonly AuthorizerInterface $auth,
        private readonly TransactionManagerInterface $tx,
        private readonly IdGeneratorInterface $ids,
        private readonly AuditLoggerInterface $audit,
        private readonly ClockInterface $clock,
        private readonly DepartmentService $departments,
        private readonly UserRepositoryInterface $users,
        private readonly PasswordHasherInterface $passwords,
    ) {
    }

    /** @return list<array<string,mixed>> */
    public function list(): array
    {
        $this->auth->authorize('employees.directory.view');
        return $this->employees->rows();
    }

    /** @return array{departments:list<string>,statuses:list<string>} */
    public function facets(): array
    {
        $this->auth->authorize('employees.directory.view');
        $names = array_map(static fn (array $d): string => $d['name'], $this->departments->list());
        return ['departments' => $names, 'statuses' => ['Active', 'Inactive']];
    }

    /** @return array<string,int> */
    public function summary(): array
    {
        $rows = $this->list();
        $inactive = array_filter($rows, static fn (array $r): bool => !$r['active']);
        return [
            'total' => count($rows), 'active' => count($rows) - count($inactive), 'inactive' => count($inactive),
            'holders' => count(array_filter($rows, static fn (array $r): bool => $r['held'] > 0)),
            'inactiveHolding' => count(array_filter($inactive, static fn (array $r): bool => $r['held'] > 0)),
            'clearing' => count(array_filter($rows, static fn (array $r): bool => $r['clearance'] !== '')),
        ];
    }

    /** @return array{today:string,departments:list<array{id:string,name:string}>} */
    public function formData(): array
    {
        $this->auth->authorize('employees.manage');
        $active = array_filter($this->departments->list(), static fn (array $d): bool => $d['active']);
        return ['today' => $this->clock->today(), 'departments' => array_values(array_map(static fn (array $d): array => ['id' => $d['id'], 'name' => $d['name']], $active))];
    }

    /** @return array<string,mixed> */
    public function get(string $id): array
    {
        $this->auth->authorize('employees.directory.view');
        $id = $this->resolveMaskedId($id);
        $e = $this->employees->find($id) ?? throw new NotFoundException('Employee not found.');
        $row = null;
        foreach ($this->employees->rows() as $r) {
            if ($r['id'] === $id) {
                $row = $r;
            }
        }
        $today = $this->clock->today();
        $mine = array_map(fn (array $a): array => $this->withStatus($a, $today), $this->employees->heldAssignments($id));
        $shared = array_map(fn (array $a): array => $this->withStatus($a, $today), $this->employees->sharedAssignments($id));
        return [
            'row' => $row, 'employee' => $e,
            'equipment' => array_values(array_filter($mine, static fn (array $a): bool => $a['status'] !== 'Returned')),
            'history' => array_values(array_filter($mine, static fn (array $a): bool => $a['status'] === 'Returned')),
            'shared' => $shared, 'clearances' => $this->employees->clearances($id), 'today' => $today,
            'incidents' => $this->employees->incidentCount($id),
        ];
    }

    /** Resolve a masked person reference (P-xxxxxx) from a detail URL back to the raw employee ID. */
    private function resolveMaskedId(string $ref): string
    {
        if (!is_masked_person_id($ref)) {
            return $ref;
        }
        foreach ($this->employees->rows() as $row) {
            if (mask_person_id((string) ($row['id'] ?? '')) === $ref) {
                return (string) $row['id'];
            }
        }
        throw new NotFoundException('Employee not found.');
    }

    /** @param array<string,mixed> $v @return string the employee id */
    public function save(array $v, ?string $id = null): string
    {
        $this->auth->authorize('employees.manage');
        return $this->tx->run(function () use ($v, $id): string {
            $name = Text::clean($v['name'] ?? '');
            $email = mb_strtolower(trim((string) ($v['email'] ?? '')));
            $position = Text::clean($v['position'] ?? '');
            $departmentId = (string) ($v['departmentId'] ?? '');
            $hireDate = (string) ($v['hireDate'] ?? '');
            $password = (string) ($v['password'] ?? '');
            $confirm = (string) ($v['passwordConfirmation'] ?? $v['password_confirmation'] ?? '');
            $current = $id !== null ? ($this->employees->find($id) ?? throw new NotFoundException('Employee not found.')) : null;

            $errs = new Errors();
            if (mb_strlen($name) < 2 || mb_strlen($name) > 120) {
                $errs->add('name', 'Enter the employee\'s full name.');
            }
            if (!filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 150) {
                $errs->add('email', 'Enter a valid e-mail address.');
            } elseif ($this->employees->emailTaken($email, $id)) {
                $errs->add('email', 'Another employee already uses this e-mail address.');
            }
            $dept = $this->employees->department($departmentId);
            if ($dept === null || (!$dept['active'] && !($current !== null && $current['departmentId'] === $departmentId))) {
                $errs->add('departmentId', 'Choose an active department.');
            }
            if ($position === '' || mb_strlen($position) > 100) {
                $errs->add('position', 'Position is required.');
            }
            if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $hireDate, $m) || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
                $errs->add('hireDate', 'Hire date is required.');
            } elseif ($hireDate > $this->clock->today()) {
                $errs->add('hireDate', 'Hire date cannot be in the future.');
            }
            if ($current === null) {
                $this->validatePassword($password, $confirm, $errs);
            } elseif ($password !== '' || $confirm !== '') {
                // Password changes for existing employees are handled through account/security flows.
                $this->validatePassword($password, $confirm, $errs);
            }
            $errs->throwIfAny();

            $data = ['name' => $name, 'departmentId' => $departmentId, 'position' => $position, 'email' => $email, 'hireDate' => $hireDate];
            if ($current !== null) {
                $this->employees->update($current['id'], $data);
                if ($password !== '') {
                    $hash = $this->passwords->hash($password);
                    $user = $this->users->findByEmployeeId($current['id']);
                    if ($user !== null) {
                        $this->users->updatePasswordHash($current['id'], $hash);
                    }
                }
                $this->audit->record('Employee updated', 'Employees', mask_person_id($current['id']) . ' A� ' . $name,
                    ['name' => $current['name'], 'department' => $current['departmentId'], 'position' => $current['position'], 'email' => $current['email']],
                    ['name' => $name, 'department' => $departmentId, 'position' => $position, 'email' => $email]);
                return $current['id'];
            }
            $newId = $this->ids->next('employees', 'EMP-', 6);
            $this->employees->insert($newId, $data);

            // Also create a login account for the employee (role: employee) with the provided password.
            $hash = $this->passwords->hash($password);
            if (!$this->users->hasAccountForEmployee($newId) && !$this->users->emailTaken($email, null)) {
                $userId = $this->ids->next('users', 'USR-', 3);
                $this->users->insertAccount($userId, $newId, $email, 'employee', 'Active', $this->clock->today(), $hash);
                $this->audit->record('User account created', 'Users', $userId . ' A� ' . $name, null, ['role' => 'employee']);
            }

            $this->audit->record('Employee added', 'Employees', mask_person_id($newId) . ' A� ' . $name, null, ['department' => $departmentId, 'position' => $position]);
            return $newId;
        });
    }

    private function validatePassword(string $password, string $confirm, Errors $errs): void
    {
        if ($password === '') {
            $errs->add('password', 'Password is required.');
            return;
        }
        if (strlen($password) < 8) {
            $errs->add('password', 'Password must be at least 8 characters long.');
        }
        if (!preg_match('/[A-Z]/', $password)) {
            $errs->add('password', 'Password must include at least 1 uppercase letter.');
        }
        if (!preg_match('/\d/', $password)) {
            $errs->add('password', 'Password must include at least 1 number.');
        }
        if ($confirm === '') {
            $errs->add('passwordConfirmation', 'Please confirm the password.');
        } elseif ($password !== $confirm) {
            $errs->add('passwordConfirmation', 'Passwords do not match.');
        }
    }

    public function setActive(string $id, bool $active): void
    {
        $this->auth->authorize('employees.manage');
        $this->tx->run(function () use ($id, $active): void {
            $e = $this->employees->find($id) ?? throw new NotFoundException('Employee not found.');
            if (!$active) {
                if ($this->auth->userId() === $id) {
                    throw new RuleViolationException('You cannot deactivate your own account.');
                }
                if ($e['status'] !== 'active') {
                    throw new RuleViolationException($e['name'] . ' is already inactive.');
                }
                $held = $this->employees->heldCount($id);
                if ($held > 0) {
                    throw new RuleViolationException($e['name'] . ' still holds ' . Text::plural($held, 'item') . '. Return or transfer ' . ($held > 1 ? 'them' : 'it') . ' (see IT Clearance) before deactivating.');
                }
                $contact = $this->employees->contactCount($id);
                if ($contact > 0) {
                    throw new RuleViolationException($e['name'] . ' is the contact person for ' . Text::plural($contact, 'shared item') . '. Transfer them to another contact first.');
                }
            } elseif ($e['status'] === 'active') {
                throw new RuleViolationException($e['name'] . ' is already active.');
            }
            $status = $active ? 'active' : 'inactive';
            $this->employees->setStatus($id, $status);
            $this->audit->record($active ? 'Employee reactivated' : 'Employee deactivated', 'Employees', mask_person_id($id) . ' · ' . $e['name'], null, ['status' => $status]);
        });
    }

    /** @param array<string,mixed> $a @return array<string,mixed> */
    private function withStatus(array $a, string $today): array
    {
        $status = $a['status'] === 'active'
            ? ($a['kind'] === 'Loan' && $a['expectedReturn'] !== '' && $a['expectedReturn'] < $today ? 'Overdue' : 'Active')
            : 'Returned';
        return ['status' => $status] + $a;
    }
}
