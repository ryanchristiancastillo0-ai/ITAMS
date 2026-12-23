<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\RecipientResolverInterface;

final class PdoRecipientResolver extends PdoRepository implements RecipientResolverInterface
{
    public function withRole(string $roleId): array
    {
        return array_map(
            static fn (array $r): string => (string) $r['employee_id'],
            $this->query(
                "SELECT u.employee_id FROM users u JOIN employees e ON e.id = u.employee_id
                 WHERE u.role_id = ? AND u.status = 'Active' AND e.status = 'active' ORDER BY u.employee_id",
                [$roleId]
            )
        );
    }

    public function onlyActive(array $employeeIds): array
    {
        if ($employeeIds === []) {
            return [];
        }
        $rows = $this->query(
            "SELECT id FROM employees WHERE status = 'active' AND id IN (" . implode(',', array_fill(0, count($employeeIds), '?')) . ')',
            array_values($employeeIds)
        );
        return array_map(static fn (array $r): string => (string) $r['id'], $rows);
    }
}
