<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\NotificationRepositoryInterface;
use PDOException;

final class PdoNotificationRepository extends PdoRepository implements NotificationRepositoryInterface
{
    private const COLUMNS = 'n.id, n.to_employee_id, n.actor_id, n.type, n.category, n.priority, n.title, n.message, n.reference_type, n.reference_id,
        n.path, n.employee_path, n.event_key, n.read_at, n.created_at, n.updated_at, n.change_seq, a.name AS actor_name';

    public function insert(array $r): bool
    {
        try {
            $this->run(
                'INSERT INTO notifications (id, to_employee_id, actor_id, type, category, priority, title, message, reference_type, reference_id, path, employee_path, event_key, read_at, created_at, updated_at, change_seq)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)',
                [$r['id'], $r['to'], $r['actorId'], $r['type'], $r['category'], $r['priority'], $r['title'], $r['message'], $r['referenceType'], $r['referenceId'],
                 $r['path'], $r['employeePath'], $r['eventKey'], $r['at'], $r['at'], $r['seq']]
            );
            return true;
        } catch (PDOException $e) {
            if (($e->errorInfo[0] ?? $e->getCode()) === '23000') {
                return false; // the unique (person, event) key: already delivered
            }
            throw $e;
        }
    }

    public function exists(string $employeeId, string $eventKey): bool
    {
        return (int) $this->scalar('SELECT COUNT(*) FROM notifications WHERE to_employee_id = ? AND event_key = ?', [$employeeId, $eventKey]) > 0;
    }

    public function find(string $id): ?array
    {
        return $this->one('SELECT * FROM notifications WHERE id = ?', [$id]);
    }

    public function page(string $employeeId, array $filter, int $limit, int $offset): array
    {
        [$where, $params] = $this->where($employeeId, $filter);
        $rows = $this->query(
            'SELECT ' . self::COLUMNS . ' FROM notifications n LEFT JOIN employees a ON a.id = n.actor_id WHERE ' . $where
            . ' ORDER BY n.created_at DESC, n.id DESC LIMIT ' . max(1, $limit) . ' OFFSET ' . max(0, $offset),
            $params
        );
        return array_map($this->shape(...), $rows);
    }

    public function count(string $employeeId, array $filter): int
    {
        [$where, $params] = $this->where($employeeId, $filter);
        return (int) $this->scalar('SELECT COUNT(*) FROM notifications n WHERE ' . $where, $params);
    }

    public function unreadCount(string $employeeId, array $mutedTypes): int
    {
        [$where, $params] = $this->where($employeeId, ['status' => 'unread', 'muted' => $mutedTypes]);
        return (int) $this->scalar('SELECT COUNT(*) FROM notifications n WHERE ' . $where, $params);
    }

    public function changesSince(string $employeeId, int $cursor, array $mutedTypes, int $limit): array
    {
        [$where, $params] = $this->where($employeeId, ['muted' => $mutedTypes]);
        $rows = $this->query(
            'SELECT ' . self::COLUMNS . ' FROM notifications n LEFT JOIN employees a ON a.id = n.actor_id WHERE ' . $where
            . ' AND n.change_seq > ? ORDER BY n.change_seq ASC, n.id ASC LIMIT ' . max(1, $limit),
            [...$params, $cursor]
        );
        return array_map($this->shape(...), $rows);
    }

    public function latestSeq(string $employeeId): int
    {
        return (int) $this->scalar('SELECT COALESCE(MAX(change_seq), 0) FROM notifications WHERE to_employee_id = ?', [$employeeId]);
    }

    public function owned(string $employeeId, array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $rows = $this->query(
            'SELECT id FROM notifications WHERE to_employee_id = ? AND id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')',
            [$employeeId, ...$ids]
        );
        return array_map(static fn (array $r): string => (string) $r['id'], $rows);
    }

    public function markRead(string $employeeId, array $ids, string $at, int $seq): int
    {
        return $this->setRead($employeeId, $ids, $at, $seq, true);
    }

    public function markUnread(string $employeeId, array $ids, string $at, int $seq): int
    {
        return $this->setRead($employeeId, $ids, $at, $seq, false);
    }

    public function markAllRead(string $employeeId, array $mutedTypes, string $at, int $seq): int
    {
        [$where, $params] = $this->where($employeeId, ['status' => 'unread', 'muted' => $mutedTypes]);
        $unqualified = str_replace('n.', '', $where);
        return $this->run('UPDATE notifications SET read_at = ?, updated_at = ?, change_seq = ? WHERE ' . $unqualified, [$at, $at, $seq, ...$params]);
    }

    public function preferences(string $employeeId): ?array
    {
        $r = $this->one('SELECT sound_enabled, toast_enabled, muted_types, push_enabled FROM notification_preferences WHERE employee_id = ?', [$employeeId]);
        if ($r === null) {
            return null;
        }
        $muted = is_string($r['muted_types']) ? json_decode($r['muted_types'], true) : $r['muted_types'];
        return ['sound' => (bool) (int) $r['sound_enabled'], 'toast' => (bool) (int) $r['toast_enabled'], 'mutedTypes' => is_array($muted) ? array_values($muted) : [], 'pushEnabled' => (bool) (int) ($r['push_enabled'] ?? 1)];
    }

    public function savePreferences(string $employeeId, array $p, string $at): void
    {
        $json = json_encode(array_values($p['mutedTypes']));
        $push = ($p['pushEnabled'] ?? true) ? 1 : 0;
        $changed = $this->run('UPDATE notification_preferences SET sound_enabled = ?, toast_enabled = ?, muted_types = ?, push_enabled = ?, updated_at = ? WHERE employee_id = ?',
            [$p['sound'] ? 1 : 0, $p['toast'] ? 1 : 0, $json, $push, $at, $employeeId]);
        if ($changed === 0 && $this->preferences($employeeId) === null) {
            $this->run('INSERT INTO notification_preferences (employee_id, sound_enabled, toast_enabled, muted_types, push_enabled, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
                [$employeeId, $p['sound'] ? 1 : 0, $p['toast'] ? 1 : 0, $json, $push, $at]);
        }
    }

    /** @param list<string> $ids */
    private function setRead(string $employeeId, array $ids, string $at, int $seq, bool $read): int
    {
        if ($ids === []) {
            return 0;
        }
        return $this->run(
            'UPDATE notifications SET read_at = ' . ($read ? '?' : 'NULL') . ', updated_at = ?, change_seq = ? WHERE to_employee_id = ? AND read_at IS ' . ($read ? 'NULL' : 'NOT NULL')
            . ' AND id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')',
            [...($read ? [$at] : []), $at, $seq, $employeeId, ...$ids]
        );
    }

    /** @param array<string,mixed> $f @return array{0:string,1:list<mixed>} */
    private function where(string $employeeId, array $f): array
    {
        $w = ['n.to_employee_id = ?'];
        $p = [$employeeId];
        if (!empty($f['muted'])) {
            $w[] = 'n.type NOT IN (' . implode(',', array_fill(0, count($f['muted']), '?')) . ')';
            array_push($p, ...$f['muted']);
        }
        if (($f['status'] ?? 'all') === 'unread') {
            $w[] = 'n.read_at IS NULL';
        } elseif (($f['status'] ?? 'all') === 'read') {
            $w[] = 'n.read_at IS NOT NULL';
        }
        foreach (['type', 'category'] as $k) {
            if (!empty($f[$k])) {
                $w[] = "n.$k = ?";
                $p[] = $f[$k];
            }
        }
        if (!empty($f['from'])) {
            $w[] = 'n.created_at >= ?';
            $p[] = $f['from'];
        }
        if (!empty($f['to'])) {
            $w[] = 'n.created_at < ?';
            $p[] = $f['to'];
        }
        if (isset($f['q']) && $f['q'] !== '') {
            $like = '%' . strtr(mb_strtolower($f['q']), ['\\' => '\\\\', '%' => '\\%', '_' => '\\_']) . '%';
            $w[] = "(LOWER(n.title) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(n.message, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(n.reference_id, '')) LIKE ? ESCAPE '\\')";
            array_push($p, $like, $like, $like);
        }
        return [implode(' AND ', $w), $p];
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function shape(array $r): array
    {
        return [
            'id' => (string) $r['id'], 'actorId' => $r['actor_id'] !== null ? (string) $r['actor_id'] : null, 'actorName' => $r['actor_name'] !== null ? (string) $r['actor_name'] : null,
            'type' => (string) $r['type'], 'category' => (string) $r['category'], 'priority' => (string) $r['priority'], 'title' => (string) $r['title'],
            'message' => $r['message'] !== null ? (string) $r['message'] : null,
            'referenceType' => $r['reference_type'] !== null ? (string) $r['reference_type'] : null, 'referenceId' => $r['reference_id'] !== null ? (string) $r['reference_id'] : null,
            'eventKey' => (string) $r['event_key'],
            'path' => $r['path'] !== null ? (string) $r['path'] : null, 'employeePath' => $r['employee_path'] !== null ? (string) $r['employee_path'] : null,
            'readAt' => $r['read_at'] !== null ? (string) $r['read_at'] : null, 'createdAt' => (string) $r['created_at'], 'updatedAt' => (string) $r['updated_at'], 'seq' => (int) $r['change_seq'],
        ];
    }
}
