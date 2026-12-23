<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface ProductRepositoryInterface
{
    /** @return list<array<string,mixed>> products with category name, on-hand quantity and whether inventory exists */
    public function rows(): array;

    /** @return array<string,mixed>|null */
    public function find(string $id): ?array;

    /** @return list<array<string,mixed>> */
    public function snapshot(): array;

    public function nameTaken(string $name, ?string $exceptId): bool;

    public function hasHistory(string $id): bool;

    /** @param array<string,mixed> $data */
    public function insert(string $id, array $data): void;

    /** @param array<string,mixed> $data */
    public function update(string $id, array $data): void;

    public function setActive(string $id, bool $active): void;
}
