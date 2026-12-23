<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface CategoryRepositoryInterface
{
    /** @return list<array<string,mixed>> categories with product counts */
    public function rows(): array;

    /** @return array{id:string,name:string,tracking:string,active:bool}|null */
    public function find(string $id): ?array;

    /** @return list<array{id:string,name:string,tracking:string,active:bool}> */
    public function snapshot(): array;

    public function nameTaken(string $name, ?string $exceptId): bool;

    public function insert(string $id, string $name, string $tracking): void;

    public function update(string $id, string $name, string $tracking): void;

    public function setActive(string $id, bool $active): void;

    public function productCount(string $id): int;

    public function activeProductCount(string $id): int;
}
