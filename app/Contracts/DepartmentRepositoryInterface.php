<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface DepartmentRepositoryInterface
{
    /** @return list<array<string,mixed>> departments with how many people/items each has */
    public function rows(): array;

    /** @return list<array{id:string,name:string}> */
    public function floors(): array;

    /** @return array{id:string,name:string,active:bool,floorId:string}|null */
    public function find(string $id): ?array;

    /** @return list<array{id:string,name:string,active:bool,floorId:string}> */
    public function snapshot(): array;

    public function nameTaken(string $name, ?string $exceptId): bool;

    public function floorExists(string $id): bool;

    public function insert(string $id, string $name, string $floorId): void;

    public function update(string $id, string $name, string $floorId): void;

    public function setActive(string $id, bool $active): void;

    public function activeEmployeeCount(string $id): int;

    public function sharedItemCount(string $id): int;
}
