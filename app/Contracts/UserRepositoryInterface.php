<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface UserRepositoryInterface
{
    /**
     * @return array{id:string,employeeId:string,name:string,email:string,roleId:string,status:string,employeeStatus:string,passwordHash:?string}|null
     */
    public function findByEmail(string $email): ?array;

    /**
     * @return array{id:string,employeeId:string,name:string,email:string,roleId:string,status:string,employeeStatus:string,passwordHash:?string}|null
     */
    public function findByEmployeeId(string $employeeId): ?array;

    /** The stored password hash of the account that belongs to this employee, or null when it has none. */
    public function passwordHashFor(string $employeeId): ?string;

    public function updatePasswordHash(string $employeeId, string $hash): void;

    public function touchLastLogin(string $userId, string $date): void;

    /** @return list<array{id:string,employeeId:string,name:string,email:string,roleId:string,status:string,department:string,lastLogin:string,createdAt:string,avatarUrl:?string}> */
    public function rows(): array;

    /** @return array{id:string,employeeId:string,name:string,email:string,roleId:string,status:string,department:string,lastLogin:string,createdAt:string,avatarUrl:?string}|null */
    public function find(string $id): ?array;

    /** Active employees who do not have a system account yet, optionally scoped by role. @return list<array{id:string,name:string,email:string}> */
    public function availableEmployees(?string $roleId = null): array;

    /** @return array{id:string,name:string,email:string,status:string}|null */
    public function employee(string $id): ?array;

    public function emailTaken(string $email, ?string $exceptId): bool;

    public function hasAccountForEmployee(string $employeeId): bool;

    public function activeAdminCount(?string $exceptId = null): int;

    public function insertAccount(string $id, string $employeeId, string $email, string $roleId, string $status, string $createdAt, ?string $passwordHash = null): void;

    public function updateAccount(string $id, string $email, string $roleId): void;

    public function setRole(string $id, string $roleId): void;

    public function setStatus(string $id, string $status): void;
}
