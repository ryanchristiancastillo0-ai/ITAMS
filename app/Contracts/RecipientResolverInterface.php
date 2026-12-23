<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface RecipientResolverInterface
{
    /** @return list<string> employee ids of active people who hold the role and have an active account */
    public function withRole(string $roleId): array;

    /** @param list<string> $employeeIds @return list<string> only those who are active employees */
    public function onlyActive(array $employeeIds): array;
}
