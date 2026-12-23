<?php
declare(strict_types=1);

namespace Itams\Services;

use DateTimeImmutable;
use DateTimeZone;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\NotificationRepositoryInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\ValidationException;
use Itams\Notifications\NotificationCatalog;

/**
 * What the signed-in person sees and does with THEIR notifications. The person always comes from the session (never from the
 * request), and every write is limited to rows that belong to them.
 */
final class NotificationQueryService
{
    private const CHANGE_LIMIT = 50;
    private const MAX_IDS = 100;

    public function __construct(
        private readonly NotificationRepositoryInterface $notifications,
        private readonly NotificationPreferenceService $preferences,
        private readonly AuthorizerInterface $auth,
        private readonly IdGeneratorInterface $ids,
        private readonly TransactionManagerInterface $tx,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * @param array<string,mixed> $q page, pageSize, q, status, type, category, from (Y-m-d), to (Y-m-d)
     * @return array<string,mixed>
     */
    public function list(array $q): array
    {
        $me = $this->auth->userId();
        $page = max(1, (int) ($q['page'] ?? 1));
        $size = min(50, max(1, (int) ($q['pageSize'] ?? 20)));
        $filter = $this->filter($q) + ['muted' => $this->preferences->mutedTypes()];
        $total = $this->notifications->count($me, $filter);
        $rows = $this->notifications->page($me, $filter, $size, ($page - 1) * $size);
        return [
            'items' => array_map($this->present(...), $rows), 'page' => $page, 'pageSize' => $size, 'total' => $total,
            'unread' => $this->notifications->unreadCount($me, $filter['muted']), 'cursor' => $this->notifications->latestSeq($me),
        ];
    }

    /**
     * Lightweight sync: the unread count plus only what changed since the browser's cursor (new rows AND read-state changes).
     * `reset` tells the browser the change set was too large or the cursor is no longer valid, so it should reload its lists.
     * @return array<string,mixed>
     */
    public function updates(int $cursor): array
    {
        $me = $this->auth->userId();
        $muted = $this->preferences->mutedTypes();
        $latest = $this->notifications->latestSeq($me);
        $unread = $this->notifications->unreadCount($me, $muted);
        if ($cursor <= 0 || $cursor > $latest) {
            return ['unread' => $unread, 'cursor' => $latest, 'items' => [], 'reset' => $cursor > $latest];
        }
        $rows = $this->notifications->changesSince($me, $cursor, $muted, self::CHANGE_LIMIT + 1);
        if (count($rows) > self::CHANGE_LIMIT) {
            return ['unread' => $unread, 'cursor' => $latest, 'items' => [], 'reset' => true];
        }
        return ['unread' => $unread, 'cursor' => $latest, 'items' => array_map($this->present(...), $rows), 'reset' => false];
    }

    /** @param list<mixed> $ids @return array<string,int> */
    public function markRead(array $ids): array
    {
        return $this->change($ids, true);
    }

    /** @param list<mixed> $ids @return array<string,int> */
    public function markUnread(array $ids): array
    {
        return $this->change($ids, false);
    }

    /** @return array<string,int> */
    public function markAllRead(): array
    {
        $me = $this->auth->userId();
        return $this->tx->run(function () use ($me): array {
            $changed = $this->notifications->markAllRead($me, $this->preferences->mutedTypes(), $this->nowUtc(), (int) $this->ids->next('notification_change', '', 1));
            return $this->result($me, $changed);
        });
    }

    /** @param list<mixed> $ids @return array<string,int> */
    private function change(array $ids, bool $read): array
    {
        $ids = array_values(array_unique(array_filter($ids, static fn ($i): bool => is_string($i) && preg_match('/^NTF-\d{1,12}$/', $i) === 1)));
        if ($ids === [] || count($ids) > self::MAX_IDS) {
            throw new ValidationException(['ids' => 'Choose between 1 and ' . self::MAX_IDS . ' notifications.']);
        }
        $me = $this->auth->userId();
        return $this->tx->run(function () use ($ids, $read, $me): array {
            $mine = $this->notifications->owned($me, $ids); // anything that is not theirs is silently ignored
            $at = $this->nowUtc();
            $seq = (int) $this->ids->next('notification_change', '', 1);
            $changed = $read ? $this->notifications->markRead($me, $mine, $at, $seq) : $this->notifications->markUnread($me, $mine, $at, $seq);
            return $this->result($me, $changed);
        });
    }

    /** @return array<string,int> */
    private function result(string $me, int $changed): array
    {
        return ['changed' => $changed, 'unread' => $this->notifications->unreadCount($me, $this->preferences->mutedTypes()), 'cursor' => $this->notifications->latestSeq($me)];
    }

    /** @param array<string,mixed> $q @return array<string,mixed> */
    private function filter(array $q): array
    {
        $status = (string) ($q['status'] ?? 'all');
        $out = ['status' => in_array($status, ['all', 'unread', 'read'], true) ? $status : 'all', 'q' => mb_substr(trim((string) ($q['q'] ?? '')), 0, 100)];
        $type = (string) ($q['type'] ?? '');
        $category = (string) ($q['category'] ?? '');
        $out['type'] = in_array($type, NotificationCatalog::TYPES, true) ? $type : '';
        $out['category'] = in_array($category, NotificationCatalog::CATEGORIES, true) ? $category : '';
        $tz = $this->clock->now()->getTimezone();
        foreach (['from' => 0, 'to' => 1] as $key => $addDays) {
            $day = (string) ($q[$key] ?? '');
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $day) === 1) {
                $d = DateTimeImmutable::createFromFormat('!Y-m-d', $day, $tz);
                if ($d !== false) {
                    $out[$key] = $d->modify("+$addDays day")->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
                }
            }
        }
        return $out;
    }

    private function nowUtc(): string
    {
        return $this->clock->now()->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function present(array $r): array
    {
        $employee = $this->auth->roleId() === 'employee';
        $dest = NotificationCatalog::safePath(mask_record_url($employee ? $r['employeePath'] : $r['path']));
        $href = '/' . $this->auth->portalPrefix() . ($dest ?? '/notifications');
        $iso = static fn (string $utc): string => str_replace(' ', 'T', $utc) . 'Z';
        $name = $r['actorName'];
        return [
            'id' => $r['id'], 'type' => $r['type'], 'category' => $r['category'], 'priority' => $r['priority'], 'title' => $r['title'], 'message' => $r['message'],
            'actor' => $name !== null ? ['id' => $r['actorId'], 'name' => $name, 'initials' => $this->initials($name)] : null,
            'referenceType' => $r['referenceType'], 'referenceId' => $r['referenceId'], 'eventKey' => $r['eventKey'] ?? '', 'href' => $href,
            'unread' => $r['readAt'] === null, 'createdAt' => $iso($r['createdAt']), 'updatedAt' => $iso($r['updatedAt']),
        ];
    }

    private function initials(string $name): string
    {
        $parts = preg_split('/\s+/u', trim($name)) ?: [];
        return mb_strtoupper(mb_substr($parts[0] ?? '', 0, 1) . (count($parts) > 1 ? mb_substr($parts[count($parts) - 1], 0, 1) : ''));
    }
}
