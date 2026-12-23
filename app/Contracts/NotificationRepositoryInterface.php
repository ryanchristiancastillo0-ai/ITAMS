<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface NotificationRepositoryInterface
{
    /** @param array<string,mixed> $row @return bool false when this person already has that event */
    public function insert(array $row): bool;

    public function exists(string $employeeId, string $eventKey): bool;

    /** @return array<string,mixed>|null one notification by id */
    public function find(string $id): ?array;

    /**
     * @param array{q?:string,status?:string,type?:string,category?:string,from?:string,to?:string,muted?:list<string>} $filter
     * @return list<array<string,mixed>>
     */
    public function page(string $employeeId, array $filter, int $limit, int $offset): array;

    /** @param array<string,mixed> $filter */
    public function count(string $employeeId, array $filter): int;

    /** @param list<string> $mutedTypes */
    public function unreadCount(string $employeeId, array $mutedTypes): int;

    /** @param list<string> $mutedTypes @return list<array<string,mixed>> rows changed after the cursor, oldest first (at most $limit) */
    public function changesSince(string $employeeId, int $cursor, array $mutedTypes, int $limit): array;

    public function latestSeq(string $employeeId): int;

    /** @param list<string> $ids @return list<string> the ids that really belong to this person */
    public function owned(string $employeeId, array $ids): array;

    /** @param list<string> $ids */
    public function markRead(string $employeeId, array $ids, string $at, int $seq): int;

    /** @param list<string> $ids */
    public function markUnread(string $employeeId, array $ids, string $at, int $seq): int;

    /** @param list<string> $mutedTypes */
    public function markAllRead(string $employeeId, array $mutedTypes, string $at, int $seq): int;

    /** @return array{sound:bool,toast:bool,mutedTypes:list<string>,pushEnabled:bool}|null */
    public function preferences(string $employeeId): ?array;

    /** @param array{sound:bool,toast:bool,mutedTypes:list<string>,pushEnabled:bool} $prefs */
    public function savePreferences(string $employeeId, array $prefs, string $at): void;
}
