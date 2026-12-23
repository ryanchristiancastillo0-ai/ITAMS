<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface SupplierRepositoryInterface
{
    /** @return list<array<string,mixed>> */
    public function rows(): array;

    /** @return array<string,mixed>|null */
    public function find(string $id): ?array;

    /** @return list<array<string,mixed>> */
    public function snapshot(): array;

    public function nameTaken(string $name, ?string $exceptId): bool;

    /** @param array{name:string,contactPerson:string,email:string,phone:string} $data */
    public function insert(string $id, array $data): void;

    /** @param array{name:string,contactPerson:string,email:string,phone:string} $data */
    public function update(string $id, array $data): void;

    public function setActive(string $id, bool $active): void;
}
