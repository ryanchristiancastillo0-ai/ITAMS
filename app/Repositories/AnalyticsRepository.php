<?php
declare(strict_types=1);

namespace Itams\Repositories;

use PDO;

final class AnalyticsRepository extends PdoRepository
{
    public function __construct(PDO $pdo)
    {
        parent::__construct($pdo);
    }

    /** @return list<array<string,mixed>> */
    public function products(): array
    {
        return $this->query(
            "SELECT p.id, p.name, p.tracking, p.unit, p.min_stock, p.unit_cost, p.category_id, c.name AS category_name
             FROM products p
             JOIN categories c ON c.id = p.category_id
             WHERE p.is_active = 1
             ORDER BY p.name ASC"
        );
    }

    /** @return list<array<string,mixed>> */
    public function categories(): array
    {
        return $this->query('SELECT id, name FROM categories WHERE is_active = 1 ORDER BY name ASC');
    }

    /** @return list<array<string,mixed>> */
    public function departments(): array
    {
        return $this->query('SELECT id, name FROM departments WHERE is_active = 1 ORDER BY name ASC');
    }

    public function totalActiveAssets(): int
    {
        return (int) $this->scalar("SELECT COUNT(*) FROM assets WHERE status <> 'Retired'");
    }

    public function availableStockUnits(): int
    {
        return (int) $this->scalar('SELECT COALESCE(SUM(qty),0) FROM supply_balances');
    }

    /** @return array{low:int,out:int} */
    public function lowOutStockCounts(): array
    {
        $rows = $this->query(
            "SELECT p.id, p.min_stock, COALESCE(SUM(sb.qty),0) AS on_hand
             FROM products p
             LEFT JOIN supply_balances sb ON sb.product_id = p.id
             WHERE p.is_active = 1 AND p.tracking = 'quantity'
             GROUP BY p.id, p.min_stock"
        );
        $low = 0; $out = 0;
        foreach ($rows as $r) {
            $on = (int) $r['on_hand']; $min = (int) $r['min_stock'];
            if ($on <= 0) { $out++; } elseif ($min > 0 && $on <= $min) { $low++; }
        }
        return ['low' => $low, 'out' => $out];
    }

    public function monthlySupplyConsumption(string $start, string $end): int
    {
        return (int) $this->scalar(
            "SELECT COALESCE(SUM(il.qty),0)
             FROM issuance_lines il
             JOIN issuances i ON i.id = il.issuance_id
             WHERE i.status = 'Completed' AND i.issued_at >= ? AND i.issued_at <= ?",
            [$start, $end]
        );
    }

    public function pendingMaintenance(): int
    {
        $repairs = (int) $this->scalar("SELECT COUNT(*) FROM repairs WHERE status IN ('Requested','In Progress','Awaiting Parts')");
        $incidents = (int) $this->scalar("SELECT COUNT(*) FROM incidents WHERE status IN ('Open','In Progress')");
        return $repairs + $incidents;
    }

    public function completedRepairs(string $start, string $end): int
    {
        return (int) $this->scalar(
            "SELECT COUNT(*) FROM repairs WHERE status = 'Completed' AND completed_at >= ? AND completed_at <= ?",
            [$start, $end]
        );
    }

    public function maintenanceExpense(string $start, string $end): float
    {
        return (float) $this->scalar(
            "SELECT COALESCE(SUM(final_cost),0) FROM repairs WHERE status = 'Completed' AND completed_at >= ? AND completed_at <= ?",
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function inventoryStatusDistribution(): array
    {
        $assets = $this->query("SELECT status, COUNT(*) AS c FROM assets GROUP BY status");
        $supply = $this->query(
            "SELECT p.id, p.min_stock, COALESCE(SUM(sb.qty),0) AS on_hand
             FROM products p LEFT JOIN supply_balances sb ON sb.product_id = p.id
             WHERE p.is_active = 1 AND p.tracking = 'quantity'
             GROUP BY p.id, p.min_stock"
        );
        $available = 0; $low = 0; $out = 0;
        foreach ($supply as $r) {
            $on = (int) $r['on_hand']; $min = (int) $r['min_stock'];
            if ($on <= 0) { $out++; } elseif ($min > 0 && $on <= $min) { $low++; } else { $available++; }
        }
        $byStatus = [];
        foreach ($assets as $r) { $byStatus[(string) $r['status']] = (int) $r['c']; }
        return [
            ['label' => 'Available Assets', 'value' => (int) ($byStatus['Available'] ?? 0)],
            ['label' => 'Assigned Assets', 'value' => (int) ($byStatus['Assigned'] ?? 0)],
            ['label' => 'Under Repair', 'value' => (int) ($byStatus['Under Repair'] ?? 0)],
            ['label' => 'On Hold', 'value' => (int) ($byStatus['On Hold'] ?? 0)],
            ['label' => 'Supply: In Stock', 'value' => $available],
            ['label' => 'Supply: Low Stock', 'value' => $low],
            ['label' => 'Supply: Out of Stock', 'value' => $out],
        ];
    }

    /** @return list<array<string,mixed>> */
    public function stockMovementTrend(string $start, string $end): array
    {
        // Real issued quantities from completed issuances.
        $issued = $this->query(
            "SELECT DATE_FORMAT(i.issued_at, '%Y-%m') AS ym, COALESCE(SUM(il.qty),0) AS qty
             FROM issuances i JOIN issuance_lines il ON il.issuance_id = i.id
             WHERE i.status='Completed' AND i.issued_at >= ? AND i.issued_at <= ?
             GROUP BY ym ORDER BY ym ASC",
            [$start, $end]
        );
        $received = $this->query(
            "SELECT DATE_FORMAT(r.delivery_date, '%Y-%m') AS ym, COALESCE(SUM(rl.accepted),0) AS qty
             FROM receipts r JOIN receipt_lines rl ON rl.receipt_id = r.id
             WHERE r.status <> 'Cancelled' AND r.delivery_date >= ? AND r.delivery_date <= ?
             GROUP BY ym ORDER BY ym ASC",
            [$start, $end]
        );
        $returned = $this->query(
            "SELECT DATE_FORMAT(rt.received_at, '%Y-%m') AS ym, COUNT(*) AS qty
             FROM returns rt
             WHERE rt.status='Completed' AND rt.received_at >= ? AND rt.received_at <= ?
             GROUP BY ym ORDER BY ym ASC",
            [$start, $end]
        );
        $map = [];
        foreach ($received as $r) { $ym=(string)$r['ym']; $map[$ym]['received'] = (int)$r['qty']; }
        foreach ($issued as $r) { $ym=(string)$r['ym']; $map[$ym]['issued'] = (int)$r['qty']; }
        foreach ($returned as $r) { $ym=(string)$r['ym']; $map[$ym]['returned'] = (int)$r['qty']; }
        ksort($map);
        $out = [];
        foreach ($map as $ym => $v) {
            $rec = (int)($v['received'] ?? 0); $iss = (int)($v['issued'] ?? 0); $ret = (int)($v['returned'] ?? 0);
            $out[] = ['period' => $ym, 'received' => $rec, 'issued' => $iss, 'returned' => $ret, 'adjustments' => 0, 'net' => $rec + $ret - $iss];
        }
        return $out;
    }

    /** @return list<array<string,mixed>> */
    public function topRequestedProducts(string $start, string $end, int $limit = 10): array
    {
        return $this->query(
            "SELECT p.id, p.name, c.name AS category_name,
                    COUNT(*) AS request_count,
                    COALESCE(SUM(r.qty),0) AS requested_qty,
                    COALESCE(SUM(CASE WHEN r.status IN ('Approved','Fulfilled','Waiting for Stock') THEN r.qty ELSE 0 END),0) AS approved_qty
             FROM requests r
             JOIN products p ON p.id = r.product_id
             JOIN categories c ON c.id = p.category_id
             WHERE r.created_at >= ? AND r.created_at <= ?
             GROUP BY p.id, p.name, c.name
             ORDER BY requested_qty DESC, request_count DESC
             LIMIT " . max(1, $limit),
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function departmentConsumption(string $start, string $end): array
    {
        return $this->query(
            "SELECT d.name AS department_name,
                    COALESCE(SUM(il.qty),0) AS issued_qty,
                    COUNT(DISTINCT i.id) AS issuance_count
             FROM departments d
             LEFT JOIN issuances i ON i.department_id = d.id AND i.status='Completed' AND i.issued_at >= ? AND i.issued_at <= ?
             LEFT JOIN issuance_lines il ON il.issuance_id = i.id
             WHERE d.is_active = 1
             GROUP BY d.id, d.name
             HAVING issued_qty > 0 OR issuance_count > 0
             ORDER BY issued_qty DESC, d.name ASC",
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function assetConditionDistribution(): array
    {
        return $this->query(
            "SELECT condition_state AS label, COUNT(*) AS value
             FROM assets
             WHERE status NOT IN ('Retired','Lost')
             GROUP BY condition_state
             ORDER BY FIELD(condition_state,'New','Good','Fair','Poor'), condition_state ASC"
        );
    }

    /** @return list<array<string,mixed>> */
    public function assignedUnassignedCounts(): array
    {
        $rows = $this->query(
            "SELECT
                SUM(CASE WHEN status='Assigned' THEN 1 ELSE 0 END) AS assigned,
                SUM(CASE WHEN status='Available' THEN 1 ELSE 0 END) AS available,
                SUM(CASE WHEN status='Under Repair' THEN 1 ELSE 0 END) AS under_repair,
                SUM(CASE WHEN status='On Hold' THEN 1 ELSE 0 END) AS on_hold
             FROM assets
             WHERE status NOT IN ('Retired','Lost')"
        );
        $r = $rows[0] ?? [];
        return [
            ['label' => 'Assigned', 'value' => (int) ($r['assigned'] ?? 0)],
            ['label' => 'Available', 'value' => (int) ($r['available'] ?? 0)],
            ['label' => 'Under Repair', 'value' => (int) ($r['under_repair'] ?? 0)],
            ['label' => 'On Hold', 'value' => (int) ($r['on_hold'] ?? 0)],
        ];
    }

    /** Daily issued demand for a product (completed issuances). @return list<array{d:string,qty:int}> */
    public function dailyDemand(string $productId, string $start, string $end): array
    {
        return $this->query(
            "SELECT i.issued_at AS d, COALESCE(SUM(il.qty),0) AS qty
             FROM issuance_lines il
             JOIN issuances i ON i.id = il.issuance_id
             WHERE il.product_id = ? AND i.status='Completed' AND i.issued_at >= ? AND i.issued_at <= ?
             GROUP BY i.issued_at
             ORDER BY i.issued_at ASC",
            [$productId, $start, $end]
        );
    }

    /** Monthly issued demand for a product. @return list<array{ym:string,qty:int}> */
    public function monthlyDemand(string $productId, string $start, string $end): array
    {
        return $this->query(
            "SELECT DATE_FORMAT(i.issued_at, '%Y-%m') AS ym, COALESCE(SUM(il.qty),0) AS qty
             FROM issuance_lines il
             JOIN issuances i ON i.id = il.issuance_id
             WHERE il.product_id = ? AND i.status='Completed' AND i.issued_at >= ? AND i.issued_at <= ?
             GROUP BY ym
             ORDER BY ym ASC",
            [$productId, $start, $end]
        );
    }

    /** Demand by weekday name for a product. @return list<array<string,mixed>> */
    public function weekdayDemand(string $productId, string $start, string $end): array
    {
        return $this->query(
            "SELECT DAYOFWEEK(i.issued_at) AS dow, DAYNAME(i.issued_at) AS day_name, COALESCE(SUM(il.qty),0) AS qty, COUNT(DISTINCT i.issued_at) AS active_days
             FROM issuance_lines il
             JOIN issuances i ON i.id = il.issuance_id
             WHERE il.product_id = ? AND i.status='Completed' AND i.issued_at >= ? AND i.issued_at <= ?
             GROUP BY dow, day_name
             ORDER BY dow ASC",
            [$productId, $start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function requestCalendar(string $productId, string $start, string $end): array
    {
        return $this->query(
            "SELECT r.created_at AS d, COALESCE(SUM(r.qty),0) AS requested_qty, COUNT(*) AS request_count
             FROM requests r
             WHERE r.product_id = ? AND r.status <> 'Cancelled' AND r.created_at >= ? AND r.created_at <= ?
             GROUP BY r.created_at
             ORDER BY r.created_at ASC",
            [$productId, $start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function supplyProductsForReorder(): array
    {
        return $this->query(
            "SELECT p.id, p.name, p.unit, p.min_stock, p.unit_cost, c.name AS category_name,
                    COALESCE(SUM(sb.qty),0) AS on_hand
             FROM products p
             JOIN categories c ON c.id = p.category_id
             LEFT JOIN supply_balances sb ON sb.product_id = p.id
             WHERE p.is_active = 1 AND p.tracking = 'quantity'
             GROUP BY p.id, p.name, p.unit, p.min_stock, p.unit_cost, c.name
             ORDER BY p.name ASC"
        );
    }

    public function issuedQtyForProductSince(string $productId, string $start, string $end): int
    {
        return (int) $this->scalar(
            "SELECT COALESCE(SUM(il.qty),0)
             FROM issuance_lines il JOIN issuances i ON i.id = il.issuance_id
             WHERE il.product_id = ? AND i.status='Completed' AND i.issued_at >= ? AND i.issued_at <= ?",
            [$productId, $start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function monthlyIssuedAllProducts(string $start, string $end): array
    {
        return $this->query(
            "SELECT il.product_id, DATE_FORMAT(i.issued_at, '%Y-%m') AS ym, COALESCE(SUM(il.qty),0) AS qty
             FROM issuance_lines il
             JOIN issuances i ON i.id = il.issuance_id
             WHERE i.status='Completed' AND i.issued_at >= ? AND i.issued_at <= ?
             GROUP BY il.product_id, ym
             ORDER BY il.product_id, ym",
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function repairTrend(string $start, string $end): array
    {
        return $this->query(
            "SELECT DATE_FORMAT(opened_at, '%Y-%m') AS ym,
                    COUNT(*) AS opened,
                    SUM(CASE WHEN status='Completed' THEN 1 ELSE 0 END) AS completed,
                    SUM(CASE WHEN status IN ('Requested','In Progress','Awaiting Parts') THEN 1 ELSE 0 END) AS pending,
                    COALESCE(SUM(CASE WHEN status='Completed' THEN final_cost ELSE 0 END),0) AS cost
             FROM repairs
             WHERE opened_at >= ? AND opened_at <= ?
             GROUP BY ym
             ORDER BY ym ASC",
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function frequentlyRepairedAssets(string $start, string $end, int $limit = 10): array
    {
        return $this->query(
            "SELECT a.id AS asset_id, p.name AS product_name, p.id AS product_id,
                    COUNT(r.id) AS repair_count,
                    COALESCE(SUM(r.final_cost),0) AS total_cost,
                    MAX(r.opened_at) AS last_repair_at
             FROM repairs r
             JOIN assets a ON a.id = r.asset_id
             JOIN products p ON p.id = a.product_id
             WHERE r.opened_at >= ? AND r.opened_at <= ?
             GROUP BY a.id, p.name, p.id
             ORDER BY repair_count DESC, total_cost DESC
             LIMIT " . max(1, $limit),
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function repairsByCategory(string $start, string $end): array
    {
        return $this->query(
            "SELECT c.name AS category_name, COUNT(r.id) AS repair_count, COALESCE(SUM(r.final_cost),0) AS total_cost
             FROM repairs r
             JOIN assets a ON a.id = r.asset_id
             JOIN products p ON p.id = a.product_id
             JOIN categories c ON c.id = p.category_id
             WHERE r.opened_at >= ? AND r.opened_at <= ?
             GROUP BY c.id, c.name
             ORDER BY repair_count DESC",
            [$start, $end]
        );
    }

    public function avgRepairResolutionDays(string $start, string $end): ?float
    {
        $v = $this->scalar(
            "SELECT AVG(DATEDIFF(completed_at, opened_at))
             FROM repairs
             WHERE status='Completed' AND completed_at IS NOT NULL AND completed_at >= ? AND completed_at <= ?",
            [$start, $end]
        );
        return $v === null ? null : round((float) $v, 1);
    }

    /** @return array<string,mixed> */
    public function maintenanceKpis(string $start, string $end): array
    {
        $opened = (int) $this->scalar("SELECT COUNT(*) FROM repairs WHERE opened_at >= ? AND opened_at <= ?", [$start, $end]);
        $completed = (int) $this->scalar("SELECT COUNT(*) FROM repairs WHERE status='Completed' AND completed_at >= ? AND completed_at <= ?", [$start, $end]);
        $pending = (int) $this->scalar("SELECT COUNT(*) FROM repairs WHERE status IN ('Requested','In Progress','Awaiting Parts')");
        $inProgress = (int) $this->scalar("SELECT COUNT(*) FROM repairs WHERE status = 'In Progress'");
        $awaitingParts = (int) $this->scalar("SELECT COUNT(*) FROM repairs WHERE status = 'Awaiting Parts'");
        $overdue = (int) $this->scalar(
            "SELECT COUNT(*) FROM repairs WHERE status IN ('Requested','In Progress','Awaiting Parts') AND expected_date IS NOT NULL AND expected_date < CURDATE()"
        );
        $cost = (float) $this->scalar("SELECT COALESCE(SUM(final_cost),0) FROM repairs WHERE status='Completed' AND completed_at >= ? AND completed_at <= ?", [$start, $end]);
        $avgDays = $this->avgRepairResolutionDays($start, $end);
        $repeatAssets = (int) $this->scalar(
            "SELECT COUNT(*) FROM (SELECT asset_id FROM repairs WHERE opened_at >= ? AND opened_at <= ? GROUP BY asset_id HAVING COUNT(*) > 1) t",
            [$start, $end]
        );
        $completionRate = $opened > 0 ? round(($completed / $opened) * 100, 1) : null;
        return compact('opened', 'completed', 'pending', 'inProgress', 'awaitingParts', 'overdue', 'cost', 'avgDays', 'repeatAssets', 'completionRate');
    }

    /* ------------------------------------------------------------------ */
    /*  Financial analytics (admin-only; guarded by service capability)    */
    /* ------------------------------------------------------------------ */

    public function assetAcquisitionCostTotal(bool $activeOnly = false): float
    {
        $sql = "SELECT COALESCE(SUM(unit_cost),0) FROM assets";
        if ($activeOnly) {
            $sql .= " WHERE status NOT IN ('Retired','Lost')";
        }
        return (float) $this->scalar($sql);
    }

    public function assetAcquisitionCostInRange(string $start, string $end, bool $activeOnly = false): float
    {
        $sql = "SELECT COALESCE(SUM(unit_cost),0) FROM assets WHERE purchase_date >= ? AND purchase_date <= ?";
        if ($activeOnly) {
            $sql .= " AND status NOT IN ('Retired','Lost')";
        }
        return (float) $this->scalar($sql, [$start, $end]);
    }

    public function maintenanceExpenseTotal(bool $completedOnly = true): float
    {
        if ($completedOnly) {
            return (float) $this->scalar("SELECT COALESCE(SUM(final_cost),0) FROM repairs WHERE status='Completed' AND final_cost IS NOT NULL");
        }
        return (float) $this->scalar("SELECT COALESCE(SUM(COALESCE(final_cost, estimate, 0)),0) FROM repairs WHERE status <> 'Cancelled'");
    }

    public function procurementSpendingTotal(): float
    {
        return (float) $this->scalar(
            "SELECT COALESCE(SUM(rl.accepted * rl.unit_cost),0)
             FROM receipt_lines rl
             JOIN receipts r ON r.id = rl.receipt_id
             WHERE r.status <> 'Cancelled'"
        );
    }

    public function procurementSpendingInRange(string $start, string $end): float
    {
        return (float) $this->scalar(
            "SELECT COALESCE(SUM(rl.accepted * rl.unit_cost),0)
             FROM receipt_lines rl
             JOIN receipts r ON r.id = rl.receipt_id
             WHERE r.status <> 'Cancelled' AND r.delivery_date >= ? AND r.delivery_date <= ?",
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function assetAcquisitionTrend(string $start, string $end): array
    {
        return $this->query(
            "SELECT DATE_FORMAT(purchase_date, '%Y-%m') AS ym,
                    COALESCE(SUM(unit_cost),0) AS acquisition_cost,
                    COUNT(*) AS asset_count
             FROM assets
             WHERE purchase_date IS NOT NULL AND purchase_date >= ? AND purchase_date <= ?
             GROUP BY ym
             ORDER BY ym ASC",
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function procurementSpendingTrend(string $start, string $end): array
    {
        return $this->query(
            "SELECT DATE_FORMAT(r.delivery_date, '%Y-%m') AS ym,
                    COALESCE(SUM(rl.accepted * rl.unit_cost),0) AS procurement_cost
             FROM receipts r
             JOIN receipt_lines rl ON rl.receipt_id = r.id
             WHERE r.status <> 'Cancelled' AND r.delivery_date >= ? AND r.delivery_date <= ?
             GROUP BY ym
             ORDER BY ym ASC",
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function maintenanceExpenseTrend(string $start, string $end): array
    {
        return $this->query(
            "SELECT DATE_FORMAT(completed_at, '%Y-%m') AS ym,
                    COALESCE(SUM(final_cost),0) AS cost,
                    COUNT(*) AS repairs
             FROM repairs
             WHERE status='Completed' AND completed_at IS NOT NULL
               AND completed_at >= ? AND completed_at <= ?
             GROUP BY ym
             ORDER BY ym ASC",
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function assetValueByCategory(bool $activeOnly = true): array
    {
        $where = $activeOnly ? "WHERE a.status NOT IN ('Retired','Lost')" : '';
        return $this->query(
            "SELECT c.name AS category_name,
                    COUNT(a.id) AS asset_count,
                    COALESCE(SUM(a.unit_cost),0) AS total_value
             FROM categories c
             LEFT JOIN products p ON p.category_id = c.id
             LEFT JOIN assets a ON a.product_id = p.id " . ($activeOnly ? "AND a.status NOT IN ('Retired','Lost')" : "") . "
             WHERE c.is_active = 1
             GROUP BY c.id, c.name
             HAVING asset_count > 0 OR total_value > 0
             ORDER BY total_value DESC, c.name ASC"
        );
    }

    /** @return list<array<string,mixed>> */
    public function departmentAssetAllocation(bool $activeOnly = true): array
    {
        $activeSql = $activeOnly ? "AND a.status NOT IN ('Retired','Lost')" : '';
        return $this->query(
            "SELECT d.name AS department_name,
                    COUNT(a.id) AS asset_count,
                    COALESCE(SUM(a.unit_cost),0) AS total_value
             FROM departments d
             LEFT JOIN assets a ON a.department_id = d.id " . $activeSql . "
             WHERE d.is_active = 1
             GROUP BY d.id, d.name
             HAVING asset_count > 0 OR total_value > 0
             ORDER BY total_value DESC, d.name ASC"
        );
    }

    /** @return list<array<string,mixed>> */
    public function mostExpensiveAssetsToMaintain(string $start, string $end, int $limit = 10): array
    {
        return $this->query(
            "SELECT a.id AS asset_id, p.name AS product_name,
                    COUNT(r.id) AS repair_count,
                    COALESCE(SUM(r.final_cost),0) AS total_cost,
                    MAX(r.completed_at) AS last_maintenance_at
             FROM repairs r
             JOIN assets a ON a.id = r.asset_id
             JOIN products p ON p.id = a.product_id
             WHERE r.status='Completed' AND r.completed_at >= ? AND r.completed_at <= ?
             GROUP BY a.id, p.name
             ORDER BY total_cost DESC, repair_count DESC
             LIMIT " . max(1, $limit),
            [$start, $end]
        );
    }

    /** @return list<array<string,mixed>> */
    public function assetsApproachingReplacement(int $limit = 20): array
    {
        // Heuristic based on existing fields only: poor/fair condition, warranty ended, or high repair cost.
        // No depreciation policy exists; this is an estimate signal, not a financial commitment.
        return $this->query(
            "SELECT a.id AS asset_id, p.name AS product_name, c.name AS category_name,
                    a.unit_cost, a.purchase_date, a.warranty_end, a.condition_state, a.status,
                    COALESCE(rep.cnt,0) AS repair_count,
                    COALESCE(rep.total_cost,0) AS total_repair_cost
             FROM assets a
             JOIN products p ON p.id = a.product_id
             JOIN categories c ON c.id = p.category_id
             LEFT JOIN (
                SELECT asset_id, COUNT(*) AS cnt, COALESCE(SUM(final_cost),0) AS total_cost
                FROM repairs WHERE status='Completed' GROUP BY asset_id
             ) rep ON rep.asset_id = a.id
             WHERE a.status IN ('Available','Assigned','On Hold','Under Repair')
               AND (
                    a.condition_state IN ('Poor','Fair')
                    OR (a.warranty_end IS NOT NULL AND a.warranty_end < CURDATE())
                    OR COALESCE(rep.cnt,0) >= 3
                    OR (a.unit_cost > 0 AND COALESCE(rep.total_cost,0) >= (a.unit_cost * 0.5))
               )
             ORDER BY
                (CASE WHEN a.condition_state='Poor' THEN 3 WHEN a.condition_state='Fair' THEN 2 ELSE 0 END) DESC,
                COALESCE(rep.total_cost,0) DESC,
                a.purchase_date ASC
             LIMIT " . max(1, $limit)
        );
    }

    public function replacementCostEstimate(): float
    {
        // Estimated as sum of current unit_cost for assets flagged as approaching replacement (existing records only).
        $rows = $this->assetsApproachingReplacement(500);
        $sum = 0.0;
        foreach ($rows as $r) { $sum += (float) ($r['unit_cost'] ?? 0); }
        return round($sum, 2);
    }
}