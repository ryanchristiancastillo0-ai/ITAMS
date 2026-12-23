<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface LocationRepositoryInterface
{
    /** @return list<array<string,mixed>> every location with what sits in it (flat; the service orders it as a tree) */
    public function all(): array;

    /** @return array{id:string,name:string,type:string,parentId:?string}|null */
    public function find(string $id): ?array;

    /** @return list<array{id:string,name:string,type:string,parentId:?string}> */
    public function snapshot(): array;

    public function nameTaken(string $name, ?string $exceptId): bool;

    public function insert(string $id, string $name, string $type, ?string $parentId): void;

    public function update(string $id, string $name, string $type, ?string $parentId): void;

    public function supplyUnits(string $id): int;

    public function childCount(string $id): int;

    /** @return bool false when other records still reference the location (the database refuses the delete) */
    public function delete(string $id): bool;
}
