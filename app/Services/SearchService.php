<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuthorizerInterface;
use PDO;

/**
 * Global search (read-only). Mirrors the role/capability scoping of the frontend search service,
 * but queries the database so the header search works against real records.
 */
final class SearchService
{
    private const MAX = 5;

    public function __construct(
        private readonly PDO $pdo,
        private readonly AuthorizerInterface $auth,
    ) {
    }

    /** @return array{query:string,groups:list<array{label:string,items:list<array<string,mixed>>}>} */
    public function search(string $raw): array
    {
        $q = trim($raw);
        $out = ['query' => $q, 'groups' => []];
        if (mb_strlen($q) < 2 || !$this->auth->isAuthenticated()) {
            return $out;
        }
        $like = '%' . $this->lower($q) . '%';
        $role = $this->auth->roleId();
        $prefix = '/' . $this->auth->portalPrefix();

        if ($role === 'employee') {
            $this->searchEmployee($out, $like, $q);
            return $out;
        }

        $this->group($out, 'Assets', $this->assets($like, $prefix));
        $this->group($out, 'Employees', $this->employees($like, $prefix));
        if ($this->auth->can('users.manage')) {
            $this->group($out, 'Users', $this->users($like, $prefix));
        }
        $this->group($out, 'Products', $this->products($like, $prefix));
        if ($this->auth->can('suppliers.manage')) {
            $this->group($out, 'Suppliers', $this->suppliers($like, $prefix));
        }
        if ($this->auth->can('requests.review')) {
            $this->group($out, 'Requests', $this->requests($like, $prefix));
        }
        $this->group($out, 'Transactions', $this->transactions($like, $prefix));
        if ($this->auth->can('departments.manage')) {
            $this->group($out, 'Departments', $this->departments($like, $prefix));
        }
        return $out;
    }

    /** @param array{query:string,groups:list<array{label:string,items:list<array<string,mixed>>}>} $out */
    private function searchEmployee(array &$out, string $like, string $q): void
    {
        $employeeId = $this->auth->userId();
        $this->group($out, 'My assets', $this->myAssets($like, $employeeId));
        $this->group($out, 'My requests', $this->myRequests($like, $employeeId));
        $this->group($out, 'My return requests', $this->myReturns($like, $employeeId));
        $this->group($out, 'My reported issues', $this->myIncidents($like, $employeeId));
    }

    /** @param array{query:string,groups:list<array{label:string,items:list<array<string,mixed>>}>} $out @param list<array<string,mixed>> $items */
    private function group(array &$out, string $label, array $items): void
    {
        if ($items !== []) {
            $out['groups'][] = ['label' => $label, 'items' => array_slice($items, 0, self::MAX)];
        }
    }

    /** @return list<array<string,mixed>> */
    private function assets(string $like, string $prefix): array
    {
        $sql = "SELECT a.id, a.serial, a.status, p.id AS product_id, p.name AS product_name,
                       COALESCE(e.name, d.name, '') AS holder_name
                FROM assets a
                JOIN products p ON p.id = a.product_id
                LEFT JOIN assignments asg ON asg.asset_id = a.id AND asg.status = 'active'
                LEFT JOIN employees e ON asg.holder_type = 'employee' AND e.id = asg.holder_id
                LEFT JOIN departments d ON asg.holder_type = 'department' AND d.id = asg.holder_id
                WHERE LOWER(CONCAT_WS(' ', a.id, a.serial, p.name, COALESCE(e.name,''), COALESCE(d.name,''))) LIKE ?
                ORDER BY a.id DESC LIMIT " . self::MAX;
        $rows = $this->rows($sql, [$like]);
        return array_map(static function (array $r) use ($prefix): array {
            $holder = trim((string) ($r['holder_name'] ?? ''));
            return [
                'title' => (string) $r['product_name'],
                'tag' => (string) $r['id'],
                'meta' => 'S/N ' . (string) $r['serial'] . ($holder !== '' ? ' · ' . $holder : ''),
                'badge' => (string) $r['status'],
                'href' => $prefix . '/inventory/assets/' . mask_person_id((string) $r['id']),
                'assetTag' => (string) $r['id'],
                'productId' => (string) $r['product_id'],
            ];
        }, $rows);
    }

    /** @return list<array<string,mixed>> */
    private function employees(string $like, string $prefix): array
    {
        $sql = "SELECT e.id, e.name, e.email, e.position, e.status, d.name AS department
                FROM employees e
                LEFT JOIN departments d ON d.id = e.department_id
                WHERE LOWER(CONCAT_WS(' ', e.id, e.name, e.email, COALESCE(d.name,''))) LIKE ?
                ORDER BY e.name ASC LIMIT " . self::MAX;
        $rows = $this->rows($sql, [$like]);
        return array_map(static function (array $r) use ($prefix): array {
            $masked = mask_person_id((string) $r['id']);
            return [
                'title' => (string) $r['name'],
                'tag' => $masked,
                'meta' => trim((string) $r['position'] . ' · ' . (string) ($r['department'] ?? ''), ' ·'),
                'badge' => (string) $r['status'] === 'active' ? '' : 'Inactive',
                'href' => $prefix . '/organization/employees/' . $masked,
            ];
        }, $rows);
    }

    /** @return list<array<string,mixed>> */
    private function users(string $like, string $prefix): array
    {
        $sql = "SELECT u.id, u.employee_id, u.email, u.role_id, u.status, e.name AS name
                FROM users u
                JOIN employees e ON e.id = u.employee_id
                WHERE LOWER(CONCAT_WS(' ', u.id, u.employee_id, u.email, u.role_id, e.name)) LIKE ?
                ORDER BY e.name ASC LIMIT " . self::MAX;
        $rows = $this->rows($sql, [$like]);
        return array_map(static function (array $r) use ($prefix): array {
            $masked = mask_person_id((string) $r['id']);
            return [
                'title' => (string) $r['name'],
                'tag' => $masked,
                'meta' => (string) $r['email'],
                'badge' => (string) $r['status'],
                'href' => $prefix . '/system/users?q=' . rawurlencode($masked),
            ];
        }, $rows);
    }

    /** @return list<array<string,mixed>> */
    private function products(string $like, string $prefix): array
    {
        $sql = "SELECT id, name, brand, model_number, tracking
                FROM products
                WHERE LOWER(CONCAT_WS(' ', id, name, COALESCE(brand,''), COALESCE(model_number,''))) LIKE ?
                ORDER BY name ASC LIMIT " . self::MAX;
        $rows = $this->rows($sql, [$like]);
        return array_map(static function (array $r) use ($prefix): array {
            return [
                'title' => (string) $r['name'],
                'tag' => (string) $r['id'],
                'meta' => (string) $r['tracking'] === 'quantity' ? 'Consumable' : 'Individually tracked',
                'badge' => '',
                'href' => $prefix . '/catalog/models?q=' . rawurlencode((string) $r['name']),
                'productId' => (string) $r['id'],
            ];
        }, $rows);
    }

    /** @return list<array<string,mixed>> */
    private function suppliers(string $like, string $prefix): array
    {
        $sql = "SELECT id, name FROM suppliers WHERE LOWER(CONCAT_WS(' ', id, name)) LIKE ? ORDER BY name ASC LIMIT " . self::MAX;
        $rows = $this->rows($sql, [$like]);
        return array_map(static function (array $r) use ($prefix): array {
            return [
                'title' => (string) $r['name'],
                'tag' => (string) $r['id'],
                'meta' => '',
                'badge' => '',
                'href' => $prefix . '/catalog/suppliers?q=' . rawurlencode((string) $r['name']),
            ];
        }, $rows);
    }

    /** @return list<array<string,mixed>> */
    private function requests(string $like, string $prefix): array
    {
        $sql = "SELECT r.id, r.status, r.created_at, p.name AS product_name, p.id AS product_id, e.name AS requester
                FROM requests r
                JOIN products p ON p.id = r.product_id
                JOIN employees e ON e.id = r.requester_id
                WHERE LOWER(CONCAT_WS(' ', r.id, e.name, p.name)) LIKE ?
                ORDER BY r.created_at DESC LIMIT " . self::MAX;
        $rows = $this->rows($sql, [$like]);
        return array_map(static function (array $r) use ($prefix): array {
            return [
                'title' => (string) $r['product_name'],
                'tag' => (string) $r['id'],
                'meta' => (string) $r['requester'],
                'badge' => (string) $r['status'],
                'href' => $prefix . '/requests/' . mask_person_id((string) $r['id']),
                'productId' => (string) $r['product_id'],
            ];
        }, $rows);
    }

    /** @return list<array<string,mixed>> */
    private function departments(string $like, string $prefix): array
    {
        $sql = "SELECT id, name, active FROM departments WHERE LOWER(CONCAT_WS(' ', id, name)) LIKE ? ORDER BY name ASC LIMIT " . self::MAX;
        $rows = $this->rows($sql, [$like]);
        return array_map(static function (array $r) use ($prefix): array {
            return [
                'title' => (string) $r['name'],
                'tag' => (string) $r['id'],
                'meta' => '',
                'badge' => ((int) $r['active'] === 1) ? '' : 'Inactive',
                'href' => $prefix . '/organization/departments?q=' . rawurlencode((string) $r['name']),
            ];
        }, $rows);
    }

    /** @return list<array<string,mixed>> */
    private function transactions(string $like, string $prefix): array
    {
        $items = [];
        foreach ($this->rows(
            "SELECT a.id, a.asset_id, a.status, a.holder_type,
                    COALESCE(e.name, d.name, '') AS holder
             FROM assignments a
             LEFT JOIN employees e ON a.holder_type='employee' AND e.id=a.holder_id
             LEFT JOIN departments d ON a.holder_type='department' AND d.id=a.holder_id
             WHERE LOWER(CONCAT_WS(' ', a.id, a.asset_id, COALESCE(e.name,''), COALESCE(d.name,''))) LIKE ?
             ORDER BY a.start_date DESC LIMIT " . self::MAX,
            [$like]
        ) as $r) {
            $items[] = [
                'title' => 'Assignment · ' . (string) $r['asset_id'],
                'tag' => (string) $r['id'],
                'meta' => (string) $r['holder'],
                'badge' => (string) $r['status'] === 'active' ? 'Assigned' : 'Returned',
                'href' => $prefix . '/assignments/' . mask_person_id((string) $r['id']),
                'assetTag' => (string) $r['asset_id'],
            ];
        }
        foreach ($this->rows(
            "SELECT id, asset_id, reason, status FROM returns WHERE LOWER(CONCAT_WS(' ', id, asset_id, reason)) LIKE ? ORDER BY requested_at DESC LIMIT " . self::MAX,
            [$like]
        ) as $r) {
            $items[] = [
                'title' => 'Return · ' . (string) $r['asset_id'],
                'tag' => (string) $r['id'],
                'meta' => (string) $r['reason'],
                'badge' => (string) $r['status'],
                'href' => $prefix . '/returns/' . mask_person_id((string) $r['id']),
                'assetTag' => (string) $r['asset_id'],
            ];
        }
        foreach ($this->rows(
            "SELECT id, asset_id, type, status FROM transfers WHERE LOWER(CONCAT_WS(' ', id, asset_id)) LIKE ? ORDER BY requested_at DESC LIMIT " . self::MAX,
            [$like]
        ) as $r) {
            $items[] = [
                'title' => 'Transfer · ' . (string) $r['asset_id'],
                'tag' => (string) $r['id'],
                'meta' => (string) $r['type'],
                'badge' => (string) $r['status'],
                'href' => $prefix . '/transfers/' . mask_person_id((string) $r['id']),
                'assetTag' => (string) $r['asset_id'],
            ];
        }
        foreach ($this->rows(
            "SELECT i.id, i.purpose, i.status, d.name AS department, (SELECT il.product_id FROM issuance_lines il WHERE il.issuance_id=i.id ORDER BY il.line_no ASC LIMIT 1) AS product_id
             FROM issuances i LEFT JOIN departments d ON d.id=i.department_id
             WHERE LOWER(CONCAT_WS(' ', i.id, i.purpose)) LIKE ? ORDER BY i.requested_at DESC LIMIT " . self::MAX,
            [$like]
        ) as $r) {
            $item = [
                'title' => 'Issuance · ' . (string) $r['purpose'],
                'tag' => (string) $r['id'],
                'meta' => (string) ($r['department'] ?? ''),
                'badge' => (string) $r['status'],
                'href' => $prefix . '/issuance/' . mask_person_id((string) $r['id']),
            ];
            if (!empty($r['product_id'])) { $item['productId'] = (string) $r['product_id']; }
            $items[] = $item;
        }
        return array_slice($items, 0, self::MAX);
    }

    /** @return list<array<string,mixed>> */
    private function myAssets(string $like, string $employeeId): array
    {
        $sql = "SELECT a.id, a.serial, a.status, p.id AS product_id, p.name AS product_name
                FROM assignments asg
                JOIN assets a ON a.id = asg.asset_id
                JOIN products p ON p.id = a.product_id
                WHERE asg.status='active' AND asg.holder_type='employee' AND asg.holder_id = ?
                  AND LOWER(CONCAT_WS(' ', a.id, a.serial, p.name)) LIKE ?
                ORDER BY a.id DESC LIMIT " . self::MAX;
        return array_map(static function (array $r): array {
            return [
                'title' => (string) $r['product_name'],
                'tag' => (string) $r['id'],
                'meta' => 'S/N ' . (string) $r['serial'],
                'badge' => (string) $r['status'],
                'href' => '/employee/my-assets',
                'assetTag' => (string) $r['id'],
                'productId' => (string) $r['product_id'],
            ];
        }, $this->rows($sql, [$employeeId, $like]));
    }

    /** @return list<array<string,mixed>> */
    private function myRequests(string $like, string $employeeId): array
    {
        $sql = "SELECT r.id, r.status, r.created_at, p.name AS product_name, p.id AS product_id
                FROM requests r JOIN products p ON p.id=r.product_id
                WHERE r.requester_id = ? AND LOWER(CONCAT_WS(' ', r.id, p.name, r.status)) LIKE ?
                ORDER BY r.created_at DESC LIMIT " . self::MAX;
        return array_map(static function (array $r): array {
            return [
                'title' => (string) $r['product_name'],
                'tag' => (string) $r['id'],
                'meta' => 'Submitted ' . (string) $r['created_at'],
                'badge' => (string) $r['status'],
                'href' => '/employee/my-requests/' . mask_person_id((string) $r['id']),
                'productId' => (string) $r['product_id'],
            ];
        }, $this->rows($sql, [$employeeId, $like]));
    }

    /** @return list<array<string,mixed>> */
    private function myReturns(string $like, string $employeeId): array
    {
        $sql = "SELECT id, asset_id, reason, status FROM returns
                WHERE holder_type='employee' AND holder_id = ? AND LOWER(CONCAT_WS(' ', id, asset_id, reason)) LIKE ?
                ORDER BY requested_at DESC LIMIT " . self::MAX;
        return array_map(static function (array $r): array {
            return [
                'title' => (string) $r['reason'],
                'tag' => (string) $r['id'],
                'meta' => (string) $r['asset_id'],
                'badge' => (string) $r['status'],
                'href' => '/employee/return-requests',
                'assetTag' => (string) $r['asset_id'],
            ];
        }, $this->rows($sql, [$employeeId, $like]));
    }

    /** @return list<array<string,mixed>> */
    private function myIncidents(string $like, string $employeeId): array
    {
        $sql = "SELECT id, asset_id, type, description, status FROM incidents
                WHERE reported_by = ? AND LOWER(CONCAT_WS(' ', id, COALESCE(asset_id,''), COALESCE(type,''), COALESCE(description,''))) LIKE ?
                ORDER BY reported_at DESC LIMIT " . self::MAX;
        return array_map(static function (array $r): array {
            return [
                'title' => (string) $r['type'],
                'tag' => (string) $r['id'],
                'meta' => (string) ($r['asset_id'] ?? ''),
                'badge' => (string) $r['status'],
                'href' => '/employee/report-issue',
                'assetTag' => (string) ($r['asset_id'] ?? ''),
            ];
        }, $this->rows($sql, [$employeeId, $like]));
    }

    /** @param list<mixed> $params @return list<array<string,mixed>> */
    private function rows(string $sql, array $params): array
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        /** @var list<array<string,mixed>> $rows */
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return $rows;
    }

    private function lower(string $value): string
    {
        return function_exists('mb_strtolower') ? mb_strtolower($value) : strtolower($value);
    }
}
