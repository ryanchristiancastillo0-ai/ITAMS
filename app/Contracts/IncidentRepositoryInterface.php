<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface IncidentRepositoryInterface
{
    /** @return list<array<string,mixed>> */
    public function rows(): array;

    /** @return array<string,mixed>|null */
    public function find(string $id): ?array;

    /** @return array<string,mixed>|null */
    public function asset(string $id): ?array;

    /** @return array<string,mixed>|null */
    public function employee(string $id): ?array;

    /** @return list<array{id:string,name:string}> */
    public function activeEmployees(): array;

    /** @return list<array{id:string,name:string}> */
    public function technicians(): array;

    /** @return list<array{id:string,label:string,status:string}> */
    public function reportableAssets(): array;

    /** @return array{id:string,status:string}|null */
    public function repair(string $id): ?array;

    public function activeAssignmentHolder(string $assetId): ?string;

    public function hasOpenLock(string $assetId): ?string;

    /** @param array<string,mixed> $data */
    public function insert(string $id, array $data): void;

    /** @param array<string,mixed> $data */
    public function update(string $id, array $data): void;
}
