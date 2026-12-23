<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface EmployeeRepositoryInterface
{
    /** @return list<array<string,mixed>> directory rows with held-equipment counts */
    public function rows(): array;

    /** @return array{id:string,name:string,departmentId:string,position:string,email:string,status:string,hireDate:string}|null */
    public function find(string $id): ?array;

    /** @return list<array<string,mixed>> */
    public function snapshot(): array;

    public function emailTaken(string $email, ?string $exceptId): bool;

    /** @return array{active:bool}|null null when the department does not exist */
    public function department(string $id): ?array;

    /** @param array{name:string,departmentId:string,position:string,email:string,hireDate:string} $data */
    public function insert(string $id, array $data): void;

    /** @param array{name:string,departmentId:string,position:string,email:string,hireDate:string} $data */
    public function update(string $id, array $data): void;

    public function setStatus(string $id, string $status): void;

    public function heldCount(string $id): int;

    public function contactCount(string $id): int;

    /** @return list<array<string,mixed>> assignments where the employee is the holder, newest first */
    public function heldAssignments(string $id): array;

    /** @return list<array<string,mixed>> active assignments of department items the employee is the contact for */
    public function sharedAssignments(string $id): array;

    /** @return list<array<string,mixed>> */
    public function clearances(string $id): array;

    public function incidentCount(string $id): int;
}
