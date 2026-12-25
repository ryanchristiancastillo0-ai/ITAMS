<?php
declare(strict_types=1);

namespace Itams\Services\Analytics;

use DateInterval;
use DatePeriod;
use DateTimeImmutable;
use Itams\Contracts\AuthorizerInterface;
use Itams\Repositories\AnalyticsRepository;

final class AnalyticsService
{
    public function __construct(
        private readonly AnalyticsRepository $repo,
        private readonly AuthorizerInterface $auth,
    ) {
    }

    private function canFinance(): bool
    {
        return $this->auth->can('finance.view');
    }

    /** @return array<string,mixed> */
    public function options(): array
    {
        $this->auth->authorize('reports.operational');
        $opts = [
            'products' => $this->repo->products(),
            'categories' => $this->repo->categories(),
            'departments' => $this->repo->departments(),
            'horizons' => [7, 30, 60, 90, 180, 365],
            'role' => $this->auth->roleId(),
            'canFinance' => $this->canFinance(),
        ];
        return $opts;
    }

    /** @param array<string,mixed> $filters */
    public function overview(array $filters): array
    {
        $this->auth->authorize('reports.operational');
        [$start, $end, $prevStart, $prevEnd] = $this->range($filters);
        $stock = $this->repo->lowOutStockCounts();
        $consumption = $this->repo->monthlySupplyConsumption($start, $end);
        $prevConsumption = $this->repo->monthlySupplyConsumption($prevStart, $prevEnd);
        $completedRepairs = $this->repo->completedRepairs($start, $end);
        $prevCompletedRepairs = $this->repo->completedRepairs($prevStart, $prevEnd);
        $pendingMaintenance = $this->repo->pendingMaintenance();
        $availableStock = $this->repo->availableStockUnits();
        $activeAssets = $this->repo->totalActiveAssets();
        $finance = $this->canFinance();

        $reorder = $this->reorderRows($filters, 5);
        $needingReorder = count(array_filter($reorder['rows'], fn($r) => in_array($r['risk'], ['Critical', 'Reorder Now', 'Reorder Soon'], true)));
        $forecastDemand = array_sum(array_map(fn($r) => (float) $r['forecastDemand'], $reorder['rows']));

        $kpis = [];
        if ($finance) {
            $acqValue = $this->repo->assetAcquisitionCostTotal(false);
            $prevAcq = $this->repo->assetAcquisitionCostInRange($prevStart, $prevEnd, false);
            $currAcq = $this->repo->assetAcquisitionCostInRange($start, $end, false);
            $maintExpense = $this->repo->maintenanceExpense($start, $end);
            $prevMaintExpense = $this->repo->maintenanceExpense($prevStart, $prevEnd);
            $assetStatus = $this->repo->inventoryStatusDistribution();
            $assigned = 0; $totalTracked = 0;
            foreach ($assetStatus as $row) {
                $label = (string) ($row['label'] ?? '');
                $val = (int) ($row['value'] ?? 0);
                if (in_array($label, ['Available Assets','Assigned Assets','Under Repair','On Hold'], true)) { $totalTracked += $val; }
                if ($label === 'Assigned Assets') { $assigned = $val; }
            }
            $utilization = $totalTracked > 0 ? round(($assigned / $totalTracked) * 100, 1) : 0.0;
            $kpis = [
                $this->kpi('Total Registered Assets', $activeAssets, null, 'assets', 'Assets not marked Retired (includes Assigned, Available, Under Repair, On Hold, Lost).', null),
                $this->kpi('Total Asset Acquisition Value', $acqValue, null, 'PHP', 'Sum of recorded acquisition unit costs for all registered assets.', null, true),
                $this->kpi('Asset Utilization Rate', $utilization, null, '%', 'Assigned assets as a share of non-retired tracked assets.', $utilization >= 70 ? 'success' : 'warning'),
                $this->kpi('Maintenance Expenses', $maintExpense, $prevMaintExpense, 'PHP', 'Final cost of completed repairs in the selected period.', null, true, 'bad_up'),
                $this->kpi('Acquisition Spending (Period)', $currAcq, $prevAcq, 'PHP', 'Asset acquisition cost recorded in the selected period (by purchase date).', null, true),
                $this->kpi('Supply Consumption', $consumption, $prevConsumption, 'units', 'Completed issuance quantity in the selected period.', null),
                $this->kpi('Products Needing Reorder', $needingReorder, null, 'products', 'Products projected to need replenishment based on recent consumption and lead time.', $needingReorder > 0 ? 'warning' : 'success'),
                $this->kpi('Pending Maintenance', $pendingMaintenance, null, 'items', 'Open/in-progress repairs and incidents.', $pendingMaintenance > 0 ? 'warning' : 'success'),
            ];
        } else {
            // IT Staff operational overview (no confidential financial totals).
            $assetStatus = $this->repo->inventoryStatusDistribution();
            $assigned = 0; $availableAssets = 0; $underRepair = 0;
            foreach ($assetStatus as $row) {
                $label = (string) ($row['label'] ?? '');
                $val = (int) ($row['value'] ?? 0);
                if ($label === 'Assigned Assets') { $assigned = $val; }
                if ($label === 'Available Assets') { $availableAssets = $val; }
                if ($label === 'Under Repair') { $underRepair = $val; }
            }
            $kpis = [
                $this->kpi('Total Managed Assets', $activeAssets, null, 'assets', 'Assets not marked Retired.', null),
                $this->kpi('Available Assets', $availableAssets, null, 'assets', 'Assets currently available for assignment.', $availableAssets > 0 ? 'success' : 'warning'),
                $this->kpi('Assigned Assets', $assigned, null, 'assets', 'Assets currently assigned to employees.', null),
                $this->kpi('Assets Under Maintenance', $underRepair, null, 'assets', 'Assets currently marked Under Repair.', $underRepair > 0 ? 'warning' : 'success'),
                $this->kpi('Pending Repair Requests', $pendingMaintenance, null, 'items', 'Open/in-progress repairs and incidents.', $pendingMaintenance > 0 ? 'warning' : 'success'),
                $this->kpi('Low Stock Products', $stock['low'], null, 'products', 'Consumable products at or below their minimum stock level.', $stock['low'] > 0 ? 'warning' : 'success'),
                $this->kpi('Out of Stock', $stock['out'], null, 'products', 'Consumable products with zero available stock.', $stock['out'] > 0 ? 'danger' : 'success'),
                $this->kpi('Supply Consumption', $consumption, $prevConsumption, 'units', 'Completed issuance quantity in the selected period.', null),
                $this->kpi('Completed Repairs', $completedRepairs, $prevCompletedRepairs, 'repairs', 'Repairs completed in the selected period.', null),
                $this->kpi('Forecast Demand (30d)', round($forecastDemand, 1), null, 'units', 'Estimated consumable demand over the next 30 days from recent issue history.', null),
            ];
        }

        return [
            'range' => ['start' => $start, 'end' => $end, 'previousStart' => $prevStart, 'previousEnd' => $prevEnd],
            'role' => $this->auth->roleId(),
            'canFinance' => $finance,
            'kpis' => $kpis,
        ];
    }

    /** @param array<string,mixed> $filters */
    public function inventory(array $filters): array
    {
        $this->auth->authorize('reports.operational');
        [$start, $end] = $this->range($filters);
        $finance = $this->canFinance();
        $status = array_values(array_filter($this->repo->inventoryStatusDistribution(), fn($r) => (int) $r['value'] > 0));
        $out = [
            'range' => ['start' => $start, 'end' => $end],
            'role' => $this->auth->roleId(),
            'canFinance' => $finance,
            'movementTrend' => $this->repo->stockMovementTrend($start, $end),
            'statusDistribution' => $status,
            'topRequested' => $this->repo->topRequestedProducts($start, $end, 10),
            'departmentConsumption' => $this->repo->departmentConsumption($start, $end),
            'conditionBreakdown' => $this->repo->assetConditionDistribution(),
            'assignedUnassigned' => $this->repo->assignedUnassignedCounts(),
        ];
        if ($finance) {
            $out['inventoryValueTotal'] = $this->repo->assetAcquisitionCostTotal(true);
            $out['inventoryValueAllAssets'] = $this->repo->assetAcquisitionCostTotal(false);
            $out['valueByCategory'] = $this->repo->assetValueByCategory(true);
            $out['acquisitionTrend'] = $this->repo->assetAcquisitionTrend($start, $end);
            $out['departmentValueAllocation'] = $this->repo->departmentAssetAllocation(true);
        }
        return $out;
    }

    /** @param array<string,mixed> $filters */
    public function demand(array $filters): array
    {
        $this->auth->authorize('reports.operational');
        [$start, $end] = $this->range($filters);
        $productId = trim((string) ($filters['product_id'] ?? ''));
        $horizon = $this->horizon($filters);
        $products = $this->repo->products();
        if ($productId === '' && $products !== []) {
            $productId = (string) $products[0]['id'];
        }
        $selected = null;
        foreach ($products as $p) { if ((string) $p['id'] === $productId) { $selected = $p; break; } }
        if ($selected === null) {
            return ['range' => compact('start', 'end'), 'product' => null, 'series' => [], 'forecast' => [], 'weekday' => [], 'monthly' => [], 'calendar' => [], 'summary' => ['message' => 'No product selected.']];
        }

        $daily = $this->repo->dailyDemand($productId, $start, $end);
        $monthly = $this->repo->monthlyDemand($productId, $start, $end);
        $weekday = $this->repo->weekdayDemand($productId, $start, $end);
        $calendar = $this->repo->requestCalendar($productId, $start, $end);

        $series = [];
        $map = [];
        foreach ($daily as $r) { $map[(string)$r['d']] = (int)$r['qty']; }
        foreach ($this->dateRange($start, $end) as $d) {
            $series[] = ['date' => $d, 'actual' => (int) ($map[$d] ?? 0)];
        }

        $forecast = $this->forecastSeries($series, $horizon);
        $total = array_sum(array_map(fn($r) => (int)$r['actual'], $series));
        $activeDays = count(array_filter($series, fn($r) => $r['actual'] > 0));
        $avgDaily = count($series) > 0 ? $total / count($series) : 0.0;
        $peak = $series;
        usort($peak, fn($a, $b) => ($b['actual'] <=> $a['actual']) ?: strcmp((string) $a['date'], (string) $b['date']));
        $peakDay = $peak[0] ?? null;

        $method = $this->selectMethod($series);
        $summary = [
            'totalDemand' => $total,
            'activeDays' => $activeDays,
            'averageDailyDemand' => round($avgDaily, 2),
            'peakDate' => $peakDay && $peakDay['actual'] > 0 ? $peakDay['date'] : null,
            'peakQty' => $peakDay && $peakDay['actual'] > 0 ? (int)$peakDay['actual'] : null,
            'method' => $method,
            'horizonDays' => $horizon,
            'dataPoints' => count($series),
            'insufficient' => count($series) < 14 || $total === 0,
        ];

        $weekdayOut = $this->normalizeWeekdays($weekday);
        return [
            'range' => compact('start', 'end'),
            'product' => $selected,
            'summary' => $summary,
            'series' => $series,
            'forecast' => $forecast,
            'monthly' => $monthly,
            'weekday' => $weekdayOut,
            'calendar' => $calendar,
        ];
    }

    /** @param array<string,mixed> $filters */
    public function maintenance(array $filters): array
    {
        $this->auth->authorize('reports.operational');
        [$start, $end] = $this->range($filters);
        $finance = $this->canFinance();
        $kpis = $this->repo->maintenanceKpis($start, $end);
        $trend = $this->repo->repairTrend($start, $end);
        $frequent = $this->repo->frequentlyRepairedAssets($start, $end, 10);
        $byCategory = $this->repo->repairsByCategory($start, $end);

        if (!$finance) {
            // IT staff: operational/technical view only; no confidential financial summaries.
            $kpis['cost'] = null;
            $kpis['costRestricted'] = true;
            $trend = array_map(function ($r) {
                $r['cost'] = null;
                return $r;
            }, $trend);
            $frequent = array_map(function ($r) {
                $r['total_cost'] = null;
                return $r;
            }, $frequent);
            $byCategory = array_map(function ($r) {
                $r['total_cost'] = null;
                return $r;
            }, $byCategory);
        }

        $out = [
            'range' => ['start' => $start, 'end' => $end],
            'role' => $this->auth->roleId(),
            'canFinance' => $finance,
            'kpis' => $kpis,
            'trend' => $trend,
            'frequentAssets' => $frequent,
            'byCategory' => $byCategory,
        ];
        if ($finance) {
            $out['mostExpensiveAssets'] = $this->repo->mostExpensiveAssetsToMaintain($start, $end, 10);
        }
        return $out;
    }

    /** @param array<string,mixed> $filters @return array{rows:list<array<string,mixed>>,summary:array<string,mixed>} */
    public function reorderRows(array $filters, int $limit = 100): array
    {
        $this->auth->authorize('reports.operational');
        [$start, $end] = $this->range($filters);
        $finance = $this->canFinance();
        $horizon = $this->horizon($filters);
        $leadDays = 7; // default when no supplier lead-time field exists
        $safetyDays = 3;
        $reviewDays = 7;
        $days = max(1, (new DateTimeImmutable($start))->diff(new DateTimeImmutable($end))->days + 1);
        $rows = [];
        foreach ($this->repo->supplyProductsForReorder() as $p) {
            $issued = $this->repo->issuedQtyForProductSince((string)$p['id'], $start, $end);
            $avgDaily = $issued / $days;
            $forecastDemand = $avgDaily * $horizon;
            $reorderPoint = (int) ceil(($avgDaily * $leadDays) + ($avgDaily * $safetyDays));
            $onHand = (int) $p['on_hand'];
            $minStock = (int) $p['min_stock'];
            $incoming = 0;
            $reserved = 0;
            $inventoryPosition = $onHand + $incoming - $reserved;
            $safetyStock = (int) ceil($avgDaily * $safetyDays);
            $target = ($avgDaily * ($leadDays + $reviewDays)) + $safetyStock;
            $suggestedQty = (int) max(0, ceil($target - $inventoryPosition));
            $daysRemaining = $avgDaily > 0 ? round($onHand / $avgDaily, 1) : null;
            $projectedStockoutDate = $avgDaily > 0 ? (new DateTimeImmutable('today'))->add(new DateInterval('P' . max(0, (int) floor($onHand / $avgDaily)) . 'D'))->format('Y-m-d') : null;
            $recommendedOrderDate = ($avgDaily > 0 && $daysRemaining !== null)
                ? (new DateTimeImmutable('today'))->add(new DateInterval('P' . max(0, (int) floor(max(0, $onHand / $avgDaily - $leadDays))) . 'D'))->format('Y-m-d')
                : null;
            $risk = $this->riskLevel($onHand, $minStock, $avgDaily, $reorderPoint, $daysRemaining, $issued);
            $action = $this->actionForRisk($risk);
            $explanation = $this->reorderExplanation($p['name'], $onHand, $avgDaily, $leadDays, $safetyStock, $reorderPoint, $daysRemaining, $issued);
            $estimatedCost = round($suggestedQty * (float)$p['unit_cost'], 2);
            $rows[] = [
                'productId' => $p['id'],
                'productName' => $p['name'],
                'categoryName' => $p['category_name'],
                'unit' => $p['unit'],
                'currentStock' => $onHand,
                'avgDailyDemand' => round($avgDaily, 2),
                'forecastDemand' => round($forecastDemand, 1),
                'daysRemaining' => $daysRemaining,
                'reorderPoint' => $reorderPoint,
                'recommendedOrderDate' => $recommendedOrderDate,
                'suggestedQty' => $suggestedQty,
                'estimatedCost' => $finance ? $estimatedCost : null,
                'projectedStockoutDate' => $projectedStockoutDate,
                'risk' => $risk,
                'action' => $action,
                'explanation' => $explanation,
                'historicalIssued' => $issued,
                'leadTimeDays' => $leadDays,
                'safetyStock' => $safetyStock,
            ];
        }
        usort($rows, function ($a, $b) {
            $rank = ['Critical' => 0, 'Reorder Now' => 1, 'Reorder Soon' => 2, 'Insufficient Data' => 3, 'Sufficient' => 4, 'Overstocked' => 5];
            return ($rank[$a['risk']] ?? 9) <=> ($rank[$b['risk']] ?? 9)
                ?: ($a['daysRemaining'] ?? 99999) <=> ($b['daysRemaining'] ?? 99999)
                ?: strcmp($a['productName'], $b['productName']);
        });
        if ($limit > 0) { $rows = array_slice($rows, 0, $limit); }
        return [
            'range' => ['start' => $start, 'end' => $end],
            'role' => $this->auth->roleId(),
            'canFinance' => $finance,
            'summary' => [
                'leadTimeDaysDefault' => $leadDays,
                'safetyDaysDefault' => $safetyDays,
                'reviewDays' => $reviewDays,
                'horizonDays' => $horizon,
                'note' => 'Lead time/safety stock use defaults because per-product replenishment settings are not yet configured; configure them before using as a purchasing commitment.',
            ],
            'rows' => $rows,
        ];
    }

    /** @param array<string,mixed> $filters */
    public function insights(array $filters): array
    {
        $this->auth->authorize('reports.operational');
        [$start, $end, $prevStart, $prevEnd] = $this->range($filters);
        $finance = $this->canFinance();
        $insights = [];

        $cons = $this->repo->monthlySupplyConsumption($start, $end);
        $prevCons = $this->repo->monthlySupplyConsumption($prevStart, $prevEnd);
        $pct = $this->pct($cons, $prevCons);
        if ($pct !== null) {
            $dir = $pct >= 0 ? 'increased' : 'decreased';
            $insights[] = $this->insight($pct > 20 ? 'warning' : 'info', 'Supply consumption ' . $dir, 'Supply consumption ' . $dir . ' by ' . abs($pct) . '% compared with the previous period (' . $cons . ' vs ' . $prevCons . ' units).', 'Review issuance patterns and confirm reorder quantities for high-demand items.', '/inventory/movements');
        }

        $reorder = $this->reorderRows($filters, 100);
        foreach ($reorder['rows'] as $r) {
            if (in_array($r['risk'], ['Critical', 'Reorder Now'], true)) {
                $msg = $r['explanation'];
                if (!$finance) {
                    // Remove any accidental cost phrasing from explanation (none today), keep operational.
                    $msg = $r['explanation'];
                }
                $insights[] = $this->insight('danger', $r['productName'] . ' needs attention', $msg, $r['action'], '/inventory/supplies');
            } elseif ($r['risk'] === 'Reorder Soon') {
                $insights[] = $this->insight('warning', $r['productName'] . ' reorder soon', $r['explanation'], $r['action'], '/inventory/supplies');
            }
        }

        $maint = $this->repo->maintenanceKpis($start, $end);
        $prevMaint = $this->repo->maintenanceKpis($prevStart, $prevEnd);
        $repairPct = $this->pct((int)$maint['opened'], (int)$prevMaint['opened']);
        if ($repairPct !== null) {
            $dir = $repairPct >= 0 ? 'increased' : 'decreased';
            $insights[] = $this->insight($repairPct > 20 ? 'warning' : 'info', 'Repair requests ' . $dir, 'Repair requests ' . $dir . ' by ' . abs($repairPct) . '% vs previous period (' . $maint['opened'] . ' vs ' . $prevMaint['opened'] . ').', 'Check recurring assets and schedule preventive maintenance where applicable.', '/maintenance/repairs');
        }

        $frequent = $this->repo->frequentlyRepairedAssets($start, $end, 3);
        foreach ($frequent as $a) {
            if ((int)$a['repair_count'] >= 2) {
                $msg = $a['asset_id'] . ' (' . $a['product_name'] . ') had ' . $a['repair_count'] . ' repairs in the selected period';
                if ($finance) {
                    $msg .= ' (total cost PHP ' . number_format((float)$a['total_cost'], 2) . ')';
                }
                $msg .= '.';
                $insights[] = $this->insight('warning', 'Recurring repairs: ' . $a['asset_id'], $msg, 'Inspect for replacement/retirement eligibility or root cause.', '/maintenance/repairs');
            }
        }

        if ($finance) {
            $expense = $this->repo->maintenanceExpense($start, $end);
            $prevExpense = $this->repo->maintenanceExpense($prevStart, $prevEnd);
            $expPct = $this->pct($expense, $prevExpense);
            if ($expPct !== null && abs($expPct) >= 5) {
                $dir = $expPct >= 0 ? 'increased' : 'decreased';
                $tone = $expPct > 15 ? 'warning' : 'info';
                $insights[] = $this->insight($tone, 'Maintenance expenses ' . $dir, 'Maintenance expenses ' . $dir . ' by ' . abs($expPct) . '% versus the previous period (PHP ' . number_format($expense, 2) . ' vs PHP ' . number_format($prevExpense, 2) . ').', 'Review high-cost repairs and recurring failure patterns before the next budget cycle.', '/analytics');
            }
            $valueByCat = $this->repo->assetValueByCategory(true);
            if ($valueByCat !== []) {
                $totalValue = array_sum(array_map(fn($r) => (float) ($r['total_value'] ?? 0), $valueByCat));
                $top = $valueByCat[0];
                $topVal = (float) ($top['total_value'] ?? 0);
                if ($totalValue > 0 && $topVal > 0) {
                    $share = round(($topVal / $totalValue) * 100, 1);
                    if ($share >= 25) {
                        $insights[] = $this->insight('info', 'Largest asset value concentration', $top['category_name'] . ' accounts for ' . $share . '% of recorded active asset acquisition value (PHP ' . number_format($topVal, 2) . ' of PHP ' . number_format($totalValue, 2) . ').', 'Use this concentration to prioritize maintenance planning and replacement budgeting.', '/analytics');
                    }
                }
            }
            $replacement = $this->repo->assetsApproachingReplacement(5);
            if ($replacement !== []) {
                $est = 0.0;
                foreach ($replacement as $r) { $est += (float) ($r['unit_cost'] ?? 0); }
                $names = array_slice(array_map(fn($r) => (string) $r['asset_id'], $replacement), 0, 3);
                $insights[] = $this->insight('warning', 'Assets approaching replacement', count($replacement) . ' asset(s) show replacement signals (poor/fair condition, warranty ended, or high repair history). Sample: ' . implode(', ', $names) . '. Estimated recorded acquisition value: PHP ' . number_format($est, 2) . '.', 'Review these assets for replacement planning; estimate is based on recorded unit cost, not a vendor quote.', '/analytics');
            }
        } else {
            // IT Staff operational insights
            if ((int) ($maint['overdue'] ?? 0) > 0) {
                $insights[] = $this->insight('warning', 'Overdue repair tasks', (int) $maint['overdue'] . ' repair(s) are past their expected completion date and still open.', 'Prioritize overdue repairs and update expected completion dates where needed.', '/maintenance/repairs');
            }
            $stock = $this->repo->lowOutStockCounts();
            if (($stock['out'] ?? 0) > 0 || ($stock['low'] ?? 0) > 0) {
                $insights[] = $this->insight(($stock['out'] ?? 0) > 0 ? 'danger' : 'warning', 'Inventory stock risk', ($stock['out'] ?? 0) . ' product(s) are out of stock and ' . ($stock['low'] ?? 0) . ' are low on stock.', 'Check reorder recommendations and confirm receiving plans for critical consumables.', '/inventory/supplies');
            }
        }

        if ($insights === []) {
            $insights[] = $this->insight('success', 'No critical alerts', 'No critical reorder or maintenance alerts were detected for the selected period.', 'Continue monitoring demand and stock levels.', '/analytics');
        }

        return ['range' => ['start' => $start, 'end' => $end], 'role' => $this->auth->roleId(), 'canFinance' => $finance, 'items' => array_slice($insights, 0, 12)];
    }

    /** @param array<string,mixed> $filters */
    public function financial(array $filters): array
    {
        $this->auth->authorize('finance.view');
        [$start, $end, $prevStart, $prevEnd] = $this->range($filters);

        $acqTotal = $this->repo->assetAcquisitionCostTotal(false);
        $acqActive = $this->repo->assetAcquisitionCostTotal(true);
        $acqPeriod = $this->repo->assetAcquisitionCostInRange($start, $end, false);
        $acqPrev = $this->repo->assetAcquisitionCostInRange($prevStart, $prevEnd, false);

        $maintPeriod = $this->repo->maintenanceExpense($start, $end);
        $maintPrev = $this->repo->maintenanceExpense($prevStart, $prevEnd);
        $maintTotal = $this->repo->maintenanceExpenseTotal(true);

        $procTotal = $this->repo->procurementSpendingTotal();
        $procPeriod = $this->repo->procurementSpendingInRange($start, $end);
        $procPrev = $this->repo->procurementSpendingInRange($prevStart, $prevEnd);

        $replacement = $this->repo->assetsApproachingReplacement(200);
        $replacementCount = count($replacement);
        $replacementCost = 0.0;
        foreach ($replacement as $r) { $replacementCost += (float) ($r['unit_cost'] ?? 0); }

        $acqTrend = $this->repo->assetAcquisitionTrend($start, $end);
        $procTrend = $this->repo->procurementSpendingTrend($start, $end);
        $maintTrend = $this->repo->maintenanceExpenseTrend($start, $end);

        // Merge monthly spend series.
        $months = [];
        foreach ($acqTrend as $r) { $ym = (string) $r['ym']; $months[$ym]['acquisition'] = (float) $r['acquisition_cost']; $months[$ym]['acquisition_count'] = (int) $r['asset_count']; }
        foreach ($procTrend as $r) { $ym = (string) $r['ym']; $months[$ym]['procurement'] = (float) $r['procurement_cost']; }
        ksort($months);
        $spendingTrend = [];
        foreach ($months as $ym => $v) {
            $spendingTrend[] = [
                'period' => $ym,
                'acquisition' => round((float) ($v['acquisition'] ?? 0), 2),
                'procurement' => round((float) ($v['procurement'] ?? 0), 2),
            ];
        }

        $maintSeries = [];
        foreach ($maintTrend as $r) {
            $maintSeries[] = ['period' => (string) $r['ym'], 'cost' => round((float) $r['cost'], 2), 'repairs' => (int) $r['repairs']];
        }

        $valueByCategory = $this->repo->assetValueByCategory(true);
        $departmentAllocation = $this->repo->departmentAssetAllocation(true);
        $expensiveAssets = $this->repo->mostExpensiveAssetsToMaintain($start, $end, 10);

        // Financial insights (admin only)
        $insights = [];
        $expPct = $this->pct($maintPeriod, $maintPrev);
        if ($expPct !== null) {
            $dir = $expPct >= 0 ? 'increased' : 'decreased';
            $insights[] = $this->insight($expPct > 10 ? 'warning' : 'info', 'Maintenance expenses ' . $dir, 'Maintenance expenses ' . $dir . ' by ' . abs($expPct) . '% compared with the previous period (PHP ' . number_format($maintPeriod, 2) . ' vs PHP ' . number_format($maintPrev, 2) . ').', 'Review high-cost assets and recurring repair categories before approval of new maintenance spend.', '/analytics');
        }
        if ($valueByCategory !== []) {
            $totalValue = array_sum(array_map(fn($r) => (float) ($r['total_value'] ?? 0), $valueByCategory));
            $top = $valueByCategory[0];
            $topVal = (float) ($top['total_value'] ?? 0);
            if ($totalValue > 0) {
                $share = round(($topVal / $totalValue) * 100, 1);
                $insights[] = $this->insight('info', 'Highest asset value category', $top['category_name'] . ' represents ' . $share . '% of active asset acquisition value (PHP ' . number_format($topVal, 2) . ').', 'Prioritize lifecycle planning and maintenance controls for high-value categories.', '/analytics');
            }
        }
        $mostCostly = $expensiveAssets[0] ?? null;
        if ($mostCostly && (float) $mostCostly['total_cost'] > 0) {
            $insights[] = $this->insight('warning', 'Highest maintenance-cost asset', $mostCostly['asset_id'] . ' (' . $mostCostly['product_name'] . ') accumulated PHP ' . number_format((float) $mostCostly['total_cost'], 2) . ' in completed repairs (' . (int) $mostCostly['repair_count'] . ' repair(s)) during the selected period.', 'Evaluate repair-vs-replacement for this asset using full service history.', '/maintenance/repairs');
        }
        if ($procPeriod > 0 || $procPrev > 0) {
            $procPct = $this->pct($procPeriod, $procPrev);
            if ($procPct !== null) {
                $dir = $procPct >= 0 ? 'increased' : 'decreased';
                $insights[] = $this->insight('info', 'Procurement spending ' . $dir, 'Procurement spending (accepted receipt lines) ' . $dir . ' by ' . abs($procPct) . '% versus the previous period (PHP ' . number_format($procPeriod, 2) . ' vs PHP ' . number_format($procPrev, 2) . ').', 'Cross-check procurement spend against stock consumption and reorder recommendations.', '/inventory/receiving');
            }
        }
        if ($replacementCount > 0) {
            $insights[] = $this->insight('warning', 'Replacement planning signal', $replacementCount . ' asset(s) currently show replacement indicators. Estimated recorded acquisition value: PHP ' . number_format($replacementCost, 2) . ' (heuristic based on condition/warranty/repair history).', 'Validate with physical inspection and vendor quotations before budgeting.', '/analytics');
        }
        if ($insights === []) {
            $insights[] = $this->insight('success', 'No financial alerts', 'No unusual financial signals were detected for the selected period based on recorded data.', 'Continue monitoring acquisition, maintenance, and procurement trends.', '/analytics');
        }

        return [
            'range' => ['start' => $start, 'end' => $end, 'previousStart' => $prevStart, 'previousEnd' => $prevEnd],
            'role' => $this->auth->roleId(),
            'canFinance' => true,
            'kpis' => [
                $this->kpi('Total Asset Acquisition Cost', $acqTotal, null, 'PHP', 'Sum of recorded acquisition unit cost for all registered assets (all statuses).', null, true),
                $this->kpi('Active Asset Acquisition Value', $acqActive, null, 'PHP', 'Sum of recorded acquisition unit cost for assets not Retired/Lost.', null, true),
                $this->kpi('Total Maintenance Expenses', $maintPeriod, $maintPrev, 'PHP', 'Final cost of completed repairs in the selected period.', null, true, 'bad_up'),
                $this->kpi('Total Procurement Spending', $procPeriod, $procPrev, 'PHP', 'Accepted receipt-line value in the selected period (delivery date).', null, true, 'bad_up'),
                $this->kpi('Lifetime Maintenance Expenses', $maintTotal, null, 'PHP', 'All-time final cost of completed repairs (recorded).', null, true),
                $this->kpi('Estimated Replacement Cost', $replacementCost, null, 'PHP', 'Estimated from recorded unit cost of assets with replacement signals (condition/warranty/repair history). Not a vendor quote.', $replacementCount > 0 ? 'warning' : 'success', true),
            ],
            'unsupported' => [
                'bookValue' => ['supported' => false, 'reason' => 'No depreciation policy or book-value field is configured for active assets. Retirements may store book value, but system-wide current book value is not available.'],
                'accumulatedDepreciation' => ['supported' => false, 'reason' => 'No depreciation method, useful-life, or salvage-value policy is configured in the current schema.'],
                'depreciationTrend' => ['supported' => false, 'reason' => 'Depreciation trend requires a defined depreciation policy and per-asset depreciation schedule.'],
            ],
            'spendingTrend' => $spendingTrend,
            'maintenanceTrend' => $maintSeries,
            'valueByCategory' => $valueByCategory,
            'departmentAllocation' => $departmentAllocation,
            'mostExpensiveAssets' => $expensiveAssets,
            'replacementCandidates' => array_map(function ($r) {
                return [
                    'assetId' => $r['asset_id'],
                    'productName' => $r['product_name'],
                    'categoryName' => $r['category_name'],
                    'unitCost' => (float) $r['unit_cost'],
                    'purchaseDate' => $r['purchase_date'],
                    'warrantyEnd' => $r['warranty_end'],
                    'condition' => $r['condition_state'],
                    'status' => $r['status'],
                    'repairCount' => (int) $r['repair_count'],
                    'totalRepairCost' => (float) $r['total_repair_cost'],
                ];
            }, $replacement),
            'insights' => $insights,
            'notes' => [
                'Acquisition cost is based on recorded asset unit_cost values. Procurement spending is based on accepted receipt lines and may overlap with asset acquisition records; totals are shown separately and not double-counted into a single grand total.',
                'Estimated replacement cost is a planning signal from existing records (condition, warranty, repair history, recorded unit cost). It is not a vendor quotation or committed budget.',
            ],
        ];
    }

    /** @param array<string,mixed> $filters @return array{0:string,1:string,2:string,3:string} */
    private function range(array $filters): array
    {
        $endRaw = trim((string) ($filters['end'] ?? ''));
        $startRaw = trim((string) ($filters['start'] ?? ''));
        $end = $this->validDate($endRaw) ? $endRaw : (new DateTimeImmutable('today'))->format('Y-m-d');
        $start = $this->validDate($startRaw) ? $startRaw : (new DateTimeImmutable($end))->sub(new DateInterval('P89D'))->format('Y-m-d');
        if ($start > $end) { [$start, $end] = [$end, $start]; }
        $days = max(1, (new DateTimeImmutable($start))->diff(new DateTimeImmutable($end))->days + 1);
        $prevEnd = (new DateTimeImmutable($start))->sub(new DateInterval('P1D'))->format('Y-m-d');
        $prevStart = (new DateTimeImmutable($start))->sub(new DateInterval('P' . $days . 'D'))->format('Y-m-d');
        return [$start, $end, $prevStart, $prevEnd];
    }

    private function validDate(string $v): bool
    {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) { return false; }
        $d = DateTimeImmutable::createFromFormat('Y-m-d', $v);
        return $d !== false && $d->format('Y-m-d') === $v;
    }

    /** @param array<string,mixed> $filters */
    private function horizon(array $filters): int
    {
        $h = (int) ($filters['horizon'] ?? 30);
        return in_array($h, [7, 30, 60, 90, 180, 365], true) ? $h : 30;
    }

    /** @return array<string,mixed> */
    private function kpi(string $label, int|float $value, int|float|null $previous, string $unit, string $tooltip, ?string $tone = null, bool $money = false, string $betterWhen = 'up_is_good'): array
    {
        $change = null; $direction = 'flat';
        if ($previous !== null) {
            if ((float)$previous === 0.0) {
                $change = (float)$value === 0.0 ? 0.0 : null;
                $direction = (float)$value === 0.0 ? 'flat' : 'up';
            } else {
                $change = round((( (float)$value - (float)$previous) / abs((float)$previous)) * 100, 1);
                $direction = $change > 0 ? 'up' : ($change < 0 ? 'down' : 'flat');
            }
        }
        return compact('label', 'value', 'previous', 'change', 'direction', 'unit', 'tooltip', 'tone', 'money', 'betterWhen');
    }

    private function pct(int|float $current, int|float $previous): ?float
    {
        if ((float)$previous === 0.0) { return (float)$current === 0.0 ? 0.0 : null; }
        return round((((float)$current - (float)$previous) / abs((float)$previous)) * 100, 1);
    }

    /** @param list<array{date:string,actual:int}> $series @return list<array{date:string,forecast:float,lower:float,upper:float}> */
    private function forecastSeries(array $series, int $horizon): array
    {
        $n = count($series);
        if ($n === 0) { return []; }
        $values = array_map(fn($r) => (float)$r['actual'], $series);
        $method = $this->selectMethod($series);
        $window = min(30, $n);
        $recent = array_slice($values, -$window);
        $avg = array_sum($recent) / max(1, count($recent));
        $weights = [];
        $sumW = 0.0;
        foreach ($recent as $i => $v) { $w = $i + 1; $weights[] = $w; $sumW += $w; }
        $wma = 0.0;
        foreach ($recent as $i => $v) { $wma += $v * ($weights[$i] / max(1, $sumW)); }
        $trend = $this->linearTrendPerDay($recent);
        $lastDate = new DateTimeImmutable($series[$n - 1]['date']);
        $errors = $this->backtestErrors($values);
        $mad = $errors !== [] ? (array_sum(array_map('abs', $errors)) / count($errors)) : 0.0;
        $out = [];
        $last = end($values);
        if ($last === false) { $last = 0.0; }
        for ($i = 1; $i <= $horizon; $i++) {
            $date = $lastDate->add(new DateInterval('P' . $i . 'D'))->format('Y-m-d');
            $base = match ($method) {
                'weighted_moving_average' => $wma + ($trend * $i),
                'linear_trend' => max(0.0, $last + ($trend * $i)),
                default => $avg,
            };
            $base = max(0.0, round($base, 2));
            $uncertainty = round(1.25 * $mad * sqrt($i), 2);
            $out[] = [
                'date' => $date,
                'forecast' => $base,
                'lower' => max(0.0, round($base - $uncertainty, 2)),
                'upper' => round($base + $uncertainty, 2),
                'method' => $method,
            ];
        }
        return $out;
    }

    /** @param list<array{date:string,actual:int}> $series */
    private function selectMethod(array $series): string
    {
        $n = count($series);
        $values = array_map(fn($r) => (float)$r['actual'], $series);
        $nonZero = count(array_filter($values, fn($v) => $v > 0));
        if ($n < 14 || $nonZero < 3) { return 'moving_average'; }
        $trend = $this->linearTrendPerDay(array_slice($values, -min(30, $n)));
        $recentAvg = array_sum(array_slice($values, -min(30, $n))) / max(1, min(30, $n));
        if (abs($trend) > max(0.05, $recentAvg * 0.02)) { return 'linear_trend'; }
        return 'weighted_moving_average';
    }

    /** @param list<float> $values */
    private function linearTrendPerDay(array $values): float
    {
        $n = count($values);
        if ($n < 2) { return 0.0; }
        $sumX = 0.0; $sumY = 0.0; $sumXY = 0.0; $sumXX = 0.0;
        foreach ($values as $i => $y) { $x = (float)$i; $sumX += $x; $sumY += $y; $sumXY += $x*$y; $sumXX += $x*$x; }
        $den = ($n * $sumXX) - ($sumX * $sumX);
        if (abs($den) < 0.000001) { return 0.0; }
        return (($n * $sumXY) - ($sumX * $sumY)) / $den;
    }

    /** Simple rolling-origin backtest errors on recent history. @param list<float> $values @return list<float> */
    private function backtestErrors(array $values): array
    {
        $n = count($values);
        $errors = [];
        $minTrain = 14;
        for ($t = $minTrain; $t < $n; $t++) {
            $train = array_slice($values, max(0, $t - 30), $t - max(0, $t - 30));
            $avg = array_sum($train) / max(1, count($train));
            $errors[] = $values[$t] - $avg;
        }
        return array_slice($errors, -30);
    }

    /** @return list<string> */
    private function dateRange(string $start, string $end): array
    {
        $period = new DatePeriod(new DateTimeImmutable($start), new DateInterval('P1D'), (new DateTimeImmutable($end))->add(new DateInterval('P1D')));
        $out = [];
        foreach ($period as $d) { $out[] = $d->format('Y-m-d'); }
        return $out;
    }

    /** @param list<array<string,mixed>> $weekday */
    private function normalizeWeekdays(array $weekday): array
    {
        $names = [1=>'Sunday',2=>'Monday',3=>'Tuesday',4=>'Wednesday',5=>'Thursday',6=>'Friday',7=>'Saturday'];
        $by = [];
        foreach ($weekday as $r) { $by[(int)$r['dow']] = $r; }
        $out = [];
        foreach ([2,3,4,5,6,7,1] as $dow) { // Mon-Sun
            $r = $by[$dow] ?? null;
            $qty = (int)($r['qty'] ?? 0);
            $activeDays = (int)($r['active_days'] ?? 0);
            $out[] = [
                'day' => $names[$dow],
                'qty' => $qty,
                'activeDays' => $activeDays,
                'avgPerActiveDay' => $activeDays > 0 ? round($qty / $activeDays, 2) : 0.0,
            ];
        }
        return $out;
    }

    private function riskLevel(int $onHand, int $minStock, float $avgDaily, int $reorderPoint, ?float $daysRemaining, int $historicalIssued): string
    {
        if ($historicalIssued <= 0 && $onHand > 0) {
            if ($minStock > 0 && $onHand <= $minStock) { return 'Reorder Soon'; }
            return 'Insufficient Data';
        }
        if ($onHand <= 0) { return 'Critical'; }
        if ($avgDaily > 0 && $daysRemaining !== null && $daysRemaining <= 7) { return 'Reorder Now'; }
        if ($onHand <= $reorderPoint || ($minStock > 0 && $onHand <= $minStock)) { return 'Reorder Soon'; }
        if ($avgDaily == 0.0 && $onHand > ($minStock * 3) && $minStock > 0) { return 'Overstocked'; }
        return 'Sufficient';
    }

    private function actionForRisk(string $risk): string
    {
        return match ($risk) {
            'Critical' => 'Create replenishment now; stock is already depleted.',
            'Reorder Now' => 'Reorder now to avoid stockout within the lead time window.',
            'Reorder Soon' => 'Plan replenishment soon; stock is approaching the reorder point.',
            'Overstocked' => 'Review purchasing quantity; stock coverage is high relative to demand.',
            'Insufficient Data' => 'Collect more consumption history or set a manual minimum stock level.',
            default => 'No reorder action required right now.',
        };
    }

    private function reorderExplanation(string $name, int $onHand, float $avgDaily, int $leadDays, int $safetyStock, int $reorderPoint, ?float $daysRemaining, int $historicalIssued): string
    {
        if ($historicalIssued <= 0) {
            return $name . ': no completed issuance history in the selected period. Current stock is ' . $onHand . ' units; set a manual minimum stock and review before purchasing.';
        }
        $daysText = $daysRemaining !== null ? $daysRemaining . ' day(s)' : 'N/A';
        return $name . ': avg daily demand ' . round($avgDaily, 2) . ' units, lead time ' . $leadDays . ' day(s), safety stock ' . $safetyStock . ', reorder point ' . $reorderPoint . '. Current stock ' . $onHand . ' unit(s), estimated coverage ' . $daysText . '.';
    }

    /** @return array<string,mixed> */
    private function insight(string $tone, string $title, string $message, string $action, string $link): array
    {
        return compact('tone', 'title', 'message', 'action', 'link');
    }
}