<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\PasswordHasherInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Contracts\UserRepositoryInterface;
use Itams\Exceptions\NotFoundException;
use Itams\Exceptions\RuleViolationException;
use Itams\Support\Errors;

/**
 * System accounts (admin only). An account links one employee to one role; roles are independent of departments.
 * Rules mirror the old browser service: active employees only, one account per employee, and the last active
 * administrator can never be demoted or deactivated.
 */
final class UserService
{
    private const ROLE_LABELS = ['admin' => 'Administrator', 'it_staff' => 'IT Staff', 'employee' => 'Employee'];
    private const STATUS_ACTIVE = 'Active';
    private const STATUS_INACTIVE = 'Inactive';

    public function __construct(
        private readonly UserRepositoryInterface $users,
        private readonly AuthorizerInterface $auth,
        private readonly TransactionManagerInterface $tx,
        private readonly IdGeneratorInterface $ids,
        private readonly AuditLoggerInterface $audit,
        private readonly ClockInterface $clock,
        private readonly PasswordHasherInterface $passwords,
    ) {
    }

    /** @return list<array<string,mixed>> */
    public function list(): array
    {
        $this->auth->authorize('users.manage');
        return array_map($this->present(...), $this->users->rows());
    }

    /** @return array{total:int,active:int,admins:int,staff:int,employees:int,inactive:int} */
    public function summary(): array
    {
        $rows = $this->list();
        $count = static fn (callable $match): int => count(array_filter($rows, $match));
        return [
            'total' => count($rows),
            'active' => $count(static fn (array $r): bool => $r['active']),
            'admins' => $count(static fn (array $r): bool => $r['role'] === 'admin' && $r['active']),
            'staff' => $count(static fn (array $r): bool => $r['role'] === 'it_staff' && $r['active']),
            'employees' => $count(static fn (array $r): bool => $r['role'] === 'employee' && $r['active']),
            'inactive' => $count(static fn (array $r): bool => !$r['active']),
        ];
    }

    /** @return array{employees:list<array{id:string,name:string,email:string}>,roles:list<array{id:string,name:string}>} */
    public function formData(?string $roleId = null): array
    {
        $this->auth->authorize('users.manage');
        $roleId = $roleId !== null && $roleId !== '' ? trim($roleId) : null;
        if ($roleId !== null && !isset(self::ROLE_LABELS[$roleId])) {
            $roleId = null;
        }
        $employees = array_map(static fn (array $e): array => [
            'id' => $e['id'],
            'name' => $e['name'] . ' · ' . $e['email'],
            'email' => $e['email'],
        ], $this->users->availableEmployees($roleId));
        $roles = [];
        foreach (self::ROLE_LABELS as $id => $name) {
            $roles[] = ['id' => $id, 'name' => $name];
        }
        return ['employees' => $employees, 'roles' => $roles];
    }

     /** @param array<string,mixed> $v @return string the new account id */
    public function create(array $v): string
    {
        $this->auth->authorize('users.manage');
        return $this->tx->run(function () use ($v): string {
            $employeeId = trim((string) ($v['employeeId'] ?? ''));
            $role = trim((string) ($v['role'] ?? ''));
            $password = (string) ($v['password'] ?? '');
            $confirm = (string) ($v['passwordConfirmation'] ?? $v['password_confirmation'] ?? '');
            $employee = $employeeId !== '' ? $this->users->employee($employeeId) : null;

            $errs = new Errors();
            if ($employee === null) {
                $errs->add('employeeId', 'Choose an employee.');
            } elseif ($employee['status'] !== 'active') {
                $errs->add('employeeId', $employee['name'] . ' is inactive.');
            } elseif ($this->users->hasAccountForEmployee($employee['id'])) {
                $errs->add('employeeId', $employee['name'] . ' already has an account.');
            }
            if (!isset(self::ROLE_LABELS[$role])) {
                $errs->add('role', 'Choose a role.');
            }
            $this->validatePassword($password, $confirm, $errs);
            $errs->throwIfAny();

            $id = $this->ids->next('users', 'USR-', 3);
            $hash = $this->passwords->hash($password);
            $this->users->insertAccount($id, $employee['id'], $employee['email'], $role, self::STATUS_ACTIVE, $this->clock->today(), $hash);
            $this->audit->record('User account created', 'Users', $id . ' A� ' . $employee['name'], null, ['role' => $role]);
            return $id;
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
    }    /** Edit an account's sign-in e-mail and role. Your own role cannot be changed. @param array<string,mixed> $v */
    public function update(string $id, array $v): void
    {
        $this->auth->authorize('users.manage');
        $this->tx->run(function () use ($id, $v): void {
            $current = $this->users->find($id) ?? throw new NotFoundException('Account not found.');
            $isSelf = $this->auth->userId() === $current['employeeId'];
            $email = mb_strtolower(trim((string) ($v['email'] ?? '')));
            $role = $isSelf ? $current['roleId'] : trim((string) ($v['role'] ?? ''));

            $errs = new Errors();
            if ($email === '') {
                $errs->add('email', 'Enter an e-mail address.');
            } elseif (!filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 150) {
                $errs->add('email', 'Enter a valid e-mail address.');
            } elseif ($this->users->emailTaken($email, $current['id'])) {
                $errs->add('email', 'Another account already uses this e-mail.');
            }
            if (!$isSelf) {
                if (!isset(self::ROLE_LABELS[$role])) {
                    $errs->add('role', 'Choose a role.');
                } elseif ($role !== $current['roleId'] && $current['roleId'] === 'admin' && $current['status'] === self::STATUS_ACTIVE && $this->users->activeAdminCount($current['id']) === 0) {
                    $errs->add('role', 'This is the last active administrator. Make another administrator first.');
                }
            }
            $errs->throwIfAny();

            $this->users->updateAccount($current['id'], $email, $role);
            $this->audit->record('User account updated', 'Users', $current['id'] . ' · ' . $current['name'],
                ['email' => $current['email'], 'role' => $current['roleId']],
                ['email' => $email, 'role' => $role]);
        });
    }

    public function setRole(string $id, string $role): void
    {
        $this->auth->authorize('users.manage');
        $this->tx->run(function () use ($id, $role): void {
            $current = $this->users->find($id) ?? throw new NotFoundException('Account not found.');
            $role = trim($role);
            if (!isset(self::ROLE_LABELS[$role])) {
                $errs = new Errors();
                $errs->add('role', 'Choose a role.');
                $errs->throwIfAny();
            }
            if ($this->auth->userId() === $current['employeeId']) {
                throw new RuleViolationException('You cannot change your own role.');
            }
            if ($current['roleId'] === 'admin' && $role !== 'admin' && $current['status'] === self::STATUS_ACTIVE && $this->users->activeAdminCount($current['id']) === 0) {
                throw new RuleViolationException('This is the last active administrator. Make another administrator first.');
            }
            if ($role === $current['roleId']) {
                return;
            }
            $this->users->setRole($current['id'], $role);
            $this->audit->record('User role changed', 'Users', $current['id'] . ' · ' . $current['name'],
                ['role' => $current['roleId']], ['role' => $role]);
        });
    }

    public function setActive(string $id, bool $active): void
    {
        $this->auth->authorize('users.manage');
        $this->tx->run(function () use ($id, $active): void {
            $current = $this->users->find($id) ?? throw new NotFoundException('Account not found.');
            $status = $active ? self::STATUS_ACTIVE : self::STATUS_INACTIVE;
            if (!$active) {
                if ($this->auth->userId() === $current['employeeId']) {
                    throw new RuleViolationException('You cannot deactivate your own account.');
                }
                if ($current['status'] !== self::STATUS_ACTIVE) {
                    throw new RuleViolationException('This account is already inactive.');
                }
                if ($current['roleId'] === 'admin' && $this->users->activeAdminCount($current['id']) === 0) {
                    throw new RuleViolationException('This is the last active administrator.');
                }
            } else {
                if ($current['status'] === self::STATUS_ACTIVE) {
                    throw new RuleViolationException('This account is already active.');
                }
                $employee = $this->users->employee($current['employeeId']);
                if ($employee !== null && $employee['status'] !== 'active') {
                    throw new RuleViolationException($employee['name'] . ' is an inactive employee. Reactivate the employee first.');
                }
            }
            $this->users->setStatus($current['id'], $status);
            $this->audit->record($active ? 'User account activated' : 'User account deactivated', 'Users', $current['id'] . ' · ' . $current['name'], null, ['status' => $status]);
        });
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function present(array $r): array
    {
        $status = $r['status'] === self::STATUS_ACTIVE ? self::STATUS_ACTIVE : self::STATUS_INACTIVE;
        return [
            'id' => $r['id'], 'employeeId' => $r['employeeId'], 'name' => $r['name'], 'email' => $r['email'],
            'role' => $r['roleId'], 'roleLabel' => self::ROLE_LABELS[$r['roleId']] ?? $r['roleId'],
            'department' => $r['department'], 'status' => $status, 'active' => $status === self::STATUS_ACTIVE,
            'lastLogin' => $r['lastLogin'], 'createdAt' => $r['createdAt'], 'avatarUrl' => $r['avatarUrl'],
            'self' => $this->auth->userId() === $r['employeeId'],
        ];
    }
}
