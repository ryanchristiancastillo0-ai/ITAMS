<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

use Itams\Database\Contracts\RowSourceInterface;
use Itams\Database\Contracts\SeederInterface;
use Itams\Database\Contracts\TableWriterInterface;
use RuntimeException;

/**
 * Writes only the admin sign-in chain after a schema reset: required locations, the admin's department and employee,
 * and the admin account itself. Role and permission reference rows are handled separately by RoleSeeder.
 */
final class AdminOnlySeeder implements SeederInterface
{
    public function __construct(private readonly RowSourceInterface $rows, private readonly TableWriterInterface $writer)
    {
    }

    public function name(): string
    {
        return 'AdminOnlySeeder';
    }

    public function run(): array
    {
        $adminUsers = array_values(array_filter(
            $this->rows->rows('users'),
            static fn (array $row): bool => ($row['role_id'] ?? null) === 'admin' && ($row['status'] ?? null) === 'Active',
        ));
        if ($adminUsers === []) {
            throw new RuntimeException('No active admin account found in the users seed data.');
        }

        $employees = $this->indexById($this->rows->rows('employees'));
        $departments = $this->indexById($this->rows->rows('departments'));
        $locations = $this->indexById($this->rows->rows('locations'));

        $employeeRows = [];
        $departmentRows = [];
        $locationIds = [];
        foreach ($adminUsers as $admin) {
            $employeeId = (string) ($admin['employee_id'] ?? '');
            $employee = $employees[$employeeId] ?? throw new RuntimeException("Admin employee $employeeId is missing from seed data.");
            $departmentId = (string) ($employee['department_id'] ?? '');
            $department = $departments[$departmentId] ?? throw new RuntimeException("Admin department $departmentId is missing from seed data.");
            $this->collectLocationChain((string) ($department['floor_id'] ?? ''), $locations, $locationIds);
            $employeeRows[$employeeId] = $employee;
            $departmentRows[$departmentId] = $department;
        }

        $locationRows = array_map(static fn (string $id): array => $locations[$id], array_keys($locationIds));

        $counts = [];
        $counts['locations'] = $this->writer->insert('locations', $locationRows);
        $counts['departments'] = $this->writer->insert('departments', array_values($departmentRows));
        $counts['employees'] = $this->writer->insert('employees', array_values($employeeRows));
        $counts['users'] = $this->writer->insert('users', $adminUsers);

        return $counts;
    }

    /** @param list<array<string,mixed>> $rows @return array<string,array<string,mixed>> */
    private function indexById(array $rows): array
    {
        $out = [];
        foreach ($rows as $row) {
            $out[(string) $row['id']] = $row;
        }
        return $out;
    }

    /** @param array<string,array<string,mixed>> $locations @param array<string,true> $collected */
    private function collectLocationChain(string $id, array $locations, array &$collected): void
    {
        if ($id === '' || isset($collected[$id])) {
            return;
        }
        $location = $locations[$id] ?? throw new RuntimeException("Admin location $id is missing from seed data.");
        $parentId = (string) ($location['parent_id'] ?? '');
        if ($parentId !== '') {
            $this->collectLocationChain($parentId, $locations, $collected);
        }
        $collected[$id] = true;
    }
}
