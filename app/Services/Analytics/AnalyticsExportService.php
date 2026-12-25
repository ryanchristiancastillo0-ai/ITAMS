<?php
declare(strict_types=1);

namespace Itams\Services\Analytics;

use DateTimeImmutable;
use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Exceptions\ValidationException;
use Itams\Services\Analytics\Export\AnalyticsCsvWriter;
use Itams\Services\Analytics\Export\AnalyticsXlsxWriter;
use RuntimeException;
use Throwable;

/**
 * Server-side analytics exports. Recalculates every dataset through AnalyticsService with the same
 * capability/filter rules as the screen, then streams CSV or writes a genuine multi-sheet .xlsx.
 */
final class AnalyticsExportService
{
    /** @var array<string,string> */
    public const DATASETS = [
        'overview' => 'Overview',
        'inventory' => 'Inventory',
        'demand' => 'Demand Forecasting',
        'maintenance' => 'Repairs & Maintenance',
        'reorder' => 'Reorder Recommendations',
        'financial' => 'Financial Analytics',
        'insights' => 'Insights',
    ];

    /** @var list<string> */
    public const FORMATS = ['csv', 'xlsx'];

    /** @var list<int> */
    private const HORIZONS = [7, 30, 60, 90, 180, 365];

    public function __construct(
        private readonly AnalyticsService $analytics,
        private readonly AuthorizerInterface $auth,
        private readonly AuditLoggerInterface $audit,
        private readonly ClockInterface $clock,
        private readonly AnalyticsCsvWriter $csv,
        private readonly AnalyticsXlsxWriter $xlsx,
    ) {
    }

    /**
     * @param array<string,mixed> $input dataset, format and optional start/end/product_id/horizon filters
     * @return array{filename:string,contentType:string,size:?int,stream:\Closure():void,cleanup:?\Closure():void}
     * @throws ValidationException
     */
    public function export(array $input): array
    {
        $this->auth->authorize('reports.operational');

        $dataset = strtolower(trim((string) ($input['dataset'] ?? '')));
        $format = strtolower(trim((string) ($input['format'] ?? '')));
        $fields = [];
        if (!array_key_exists($dataset, self::DATASETS)) {
            $fields['dataset'] = 'Choose a supported analytics dataset.';
        }
        if (!in_array($format, self::FORMATS, true)) {
            $fields['format'] = 'Choose CSV or Excel (.xlsx).';
        }
        if ($dataset === 'financial') {
            $this->auth->authorize('finance.view');
        }
        $filters = $this->validateFilters($input, $fields);
        if ($fields !== []) {
            throw new ValidationException($fields, 'Please correct the export options.');
        }

        $built = $this->build($dataset, $filters);
        $sheets = $built['sheets'];
        $range = $built['range'];
        $primaryIndex = $built['primary'];
        $generatedAt = $this->clock->now();
        $sheets[] = $this->reportInfoSheet($dataset, $format, $filters, $range, $generatedAt);

        $filename = 'itams-analytics-' . $dataset . '-' . $generatedAt->format('Ymd-His') . '.' . $format;
        $primaryRows = count($sheets[$primaryIndex]['rows'] ?? []);

        try {
            $this->audit->record(
                'Exported analytics report',
                'Analytics',
                $dataset,
                null,
                [
                    'format' => $format,
                    'filters' => $filters,
                    'range' => $range,
                    'rows' => $primaryRows,
                ],
                'Analytics export downloaded as ' . strtoupper($format),
            );
        } catch (Throwable $e) {
            // Exporting is a read operation; an audit sink outage must not block the authorized download.
            error_log('Analytics export audit failed: ' . $e->getMessage());
        }

        if ($format === 'csv') {
            $writer = $this->csv;
            $sheet = $sheets[$primaryIndex];
            $stream = static function () use ($writer, $sheet): void {
                $out = fopen('php://output', 'wb');
                if ($out === false) {
                    throw new RuntimeException('Could not open the download stream.');
                }
                try {
                    $writer->write($out, $sheet);
                } finally {
                    fclose($out);
                }
            };
            return [
                'filename' => $filename,
                'contentType' => 'text/csv; charset=utf-8',
                'size' => null,
                'stream' => $stream,
                'cleanup' => null,
            ];
        }

        $path = $this->xlsx->write($sheets);
        $cleanup = static function () use ($path): void {
            if (is_file($path)) {
                @unlink($path);
            }
        };
        // Safety net if the response is never sent (for example a fatal error in the host).
        register_shutdown_function($cleanup);
        $size = @filesize($path);
        $stream = static function () use ($path): void {
            $in = fopen($path, 'rb');
            if ($in === false) {
                throw new RuntimeException('Could not read the generated workbook.');
            }
            try {
                fpassthru($in);
            } finally {
                fclose($in);
            }
        };
        return [
            'filename' => $filename,
            'contentType' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'size' => is_int($size) ? $size : null,
            'stream' => $stream,
            'cleanup' => $cleanup,
        ];
    }

    /**
     * @param array<string,mixed> $input
     * @param array<string,string> $fields
     * @return array{start:string,end:string,product_id:string,horizon:string}
     */
    private function validateFilters(array $input, array &$fields): array
    {
        $start = trim((string) ($input['start'] ?? ''));
        $end = trim((string) ($input['end'] ?? ''));
        $productId = trim((string) ($input['product_id'] ?? ''));
        $horizon = trim((string) ($input['horizon'] ?? ''));

        if ($start !== '' && !$this->validDate($start)) {
            $fields['start'] = 'Start date must be a valid YYYY-MM-DD date.';
        }
        if ($end !== '' && !$this->validDate($end)) {
            $fields['end'] = 'End date must be a valid YYYY-MM-DD date.';
        }
        if ($start !== '' && $end !== '' && $this->validDate($start) && $this->validDate($end) && $start > $end) {
            $fields['end'] = 'End date must be on or after the start date.';
        }
        if ($horizon !== '' && (!ctype_digit($horizon) || !in_array((int) $horizon, self::HORIZONS, true))) {
            $fields['horizon'] = 'Horizon must be one of 7, 30, 60, 90, 180 or 365 days.';
        }
        if ($productId !== '') {
            $known = false;
            foreach ($this->analytics->options()['products'] as $p) {
                if ((string) ($p['id'] ?? '') === $productId) {
                    $known = true;
                    break;
                }
            }
            if (!$known) {
                $fields['product_id'] = 'Choose a valid active product.';
            }
        }
        return [
            'start' => $start,
            'end' => $end,
            'product_id' => $productId,
            'horizon' => $horizon === '' ? '' : (string) (int) $horizon,
        ];
    }

    private function validDate(string $value): bool
    {
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) !== 1) {
            return false;
        }
        $d = DateTimeImmutable::createFromFormat('Y-m-d', $value);
        return $d !== false && $d->format('Y-m-d') === $value;
    }

    /**
     * @param array{start:string,end:string,product_id:string,horizon:string} $filters
     * @return array{sheets:list<array<string,mixed>>,primary:int,range:array<string,mixed>}
     */
    private function build(string $dataset, array $filters): array
    {
        return match ($dataset) {
            'overview' => $this->overview($filters),
            'inventory' => $this->inventory($filters),
            'demand' => $this->demand($filters),
            'maintenance' => $this->maintenance($filters),
            'reorder' => $this->reorder($filters),
            'financial' => $this->financial($filters),
            'insights' => $this->insights($filters),
            default => throw new RuntimeException('Unsupported analytics dataset.'),
        };
    }

    /** @param array<string,mixed> $filters */
    private function overview(array $filters): array
    {
        $overview = $this->analytics->overview($filters);
        $inventory = $this->analytics->inventory($filters);

        $kpiRows = [];
        foreach ($overview['kpis'] as $k) {
            $money = (bool) ($k['money'] ?? false);
            $value = $k['value'];
            $valueType = $money ? 'currency' : (is_int($value) || (is_float($value) && floor($value) === $value) ? 'int' : 'number');
            $previous = $k['previous'] === null ? null : ['value' => $k['previous'], 'type' => $money ? 'currency' : 'number'];
            $change = $k['change'] === null ? null : ['value' => round((float) $k['change'] / 100, 6), 'type' => 'percent'];
            $kpiRows[] = [
                'metric' => (string) $k['label'],
                'value' => ['value' => $value, 'type' => $valueType],
                'previous' => $previous,
                'change_percent' => $change,
                'direction' => (string) ($k['direction'] ?? 'flat'),
                'unit' => (string) ($k['unit'] ?? ''),
                'context' => (string) ($k['tooltip'] ?? ''),
            ];
        }

        $sheets = [
            $this->sheet('Summary KPIs', [
                ['key' => 'metric', 'label' => 'Metric', 'type' => 'text', 'width' => 26],
                ['key' => 'value', 'label' => 'Value', 'type' => 'number'],
                ['key' => 'previous', 'label' => 'Previous Period', 'type' => 'number'],
                ['key' => 'change_percent', 'label' => 'Change %', 'type' => 'percent'],
                ['key' => 'direction', 'label' => 'Direction', 'type' => 'text'],
                ['key' => 'unit', 'label' => 'Unit', 'type' => 'text'],
                ['key' => 'context', 'label' => 'Context', 'type' => 'text', 'wrap' => true, 'width' => 44],
            ], $kpiRows),
            $this->stockMovementSheet($inventory),
            $this->inventoryStatusSheet($inventory),
            $this->topRequestedSheet($inventory),
        ];
        return ['sheets' => $sheets, 'primary' => 0, 'range' => $overview['range'] ?? []];
    }

    /** @param array<string,mixed> $filters */
    private function inventory(array $filters): array
    {
        $inventory = $this->analytics->inventory($filters);
        $sheets = [
            $this->departmentConsumptionSheet($inventory),
            $this->stockMovementSheet($inventory),
            $this->inventoryStatusSheet($inventory),
            $this->topRequestedSheet($inventory),
        ];
        return ['sheets' => $sheets, 'primary' => 0, 'range' => $inventory['range'] ?? []];
    }

    /** @param array<string,mixed> $filters */
    private function demand(array $filters): array
    {
        $demand = $this->analytics->demand($filters);
        $product = is_array($demand['product'] ?? null) ? $demand['product'] : null;
        $summary = is_array($demand['summary'] ?? null) ? $demand['summary'] : [];
        $methodLabels = [
            'weighted_moving_average' => 'Weighted moving average',
            'linear_trend' => 'Linear trend',
            'moving_average' => 'Rolling moving average',
        ];
        $method = (string) ($summary['method'] ?? '');
        $summaryRows = [
            ['metric' => 'Product', 'value' => $product ? (string) ($product['name'] ?? '') : 'No product selected', 'notes' => $product ? 'ID: ' . (string) ($product['id'] ?? '') : 'No active product matched the filter.'],
            ['metric' => 'Category', 'value' => $product ? (string) ($product['category_name'] ?? '') : '', 'notes' => ''],
            ['metric' => 'Total Demand (units)', 'value' => ['value' => (int) ($summary['totalDemand'] ?? 0), 'type' => 'int'], 'notes' => 'Completed issuance quantity in the selected period.'],
            ['metric' => 'Active Demand Days', 'value' => ['value' => (int) ($summary['activeDays'] ?? 0), 'type' => 'int'], 'notes' => 'Days with at least one completed issuance.'],
            ['metric' => 'Average Daily Demand', 'value' => ['value' => (float) ($summary['averageDailyDemand'] ?? 0), 'type' => 'number'], 'notes' => 'Units/day across all calendar days in the period.'],
            ['metric' => 'Peak Date', 'value' => !empty($summary['peakDate']) ? ['value' => (string) $summary['peakDate'], 'type' => 'date'] : null, 'notes' => 'Highest single-day issued quantity.'],
            ['metric' => 'Peak Quantity', 'value' => isset($summary['peakQty']) ? ['value' => (int) $summary['peakQty'], 'type' => 'int'] : null, 'notes' => 'Units issued on the peak date.'],
            ['metric' => 'Forecast Method', 'value' => $methodLabels[$method] ?? ($method !== '' ? $method : 'N/A'), 'notes' => 'Selected from recent demand behavior.'],
            ['metric' => 'Forecast Horizon', 'value' => ['value' => (int) ($summary['horizonDays'] ?? 0), 'type' => 'int'], 'notes' => 'Days projected after the period end.'],
            ['metric' => 'Daily Data Points', 'value' => ['value' => (int) ($summary['dataPoints'] ?? 0), 'type' => 'int'], 'notes' => 'Calendar days represented in the demand series.'],
            ['metric' => 'Sparse History', 'value' => !empty($summary['insufficient']) ? 'Yes' : 'No', 'notes' => 'Sparse history uses a simple baseline estimate and should be reviewed before purchasing.'],
            ['metric' => 'Forecast Days', 'value' => ['value' => count($demand['forecast'] ?? []), 'type' => 'int'], 'notes' => 'Rows in the forecast series.'],
            ['metric' => 'Uncertainty Band', 'value' => 'Rolling backtest MAD', 'notes' => 'Lower/upper bounds use 1.25 x MAD x square root of day ahead.'],
        ];
        $summarySheet = $this->sheet('Demand Summary', [
            ['key' => 'metric', 'label' => 'Metric', 'type' => 'text', 'width' => 26],
            ['key' => 'value', 'label' => 'Value', 'type' => 'text', 'width' => 24],
            ['key' => 'notes', 'label' => 'Notes', 'type' => 'text', 'wrap' => true, 'width' => 52],
        ], $summaryRows);

        $timeline = [];
        foreach ($demand['series'] ?? [] as $r) {
            $date = (string) $r['date'];
            $timeline[$date] = [
                'date' => $date,
                'actual' => ['value' => (int) ($r['actual'] ?? 0), 'type' => 'int'],
                'forecast' => null,
                'lower' => null,
                'upper' => null,
                'record_type' => 'Actual',
            ];
        }
        foreach ($demand['forecast'] ?? [] as $r) {
            $date = (string) $r['date'];
            $row = $timeline[$date] ?? ['date' => $date, 'actual' => null, 'forecast' => null, 'lower' => null, 'upper' => null, 'record_type' => 'Forecast'];
            $row['forecast'] = ['value' => (float) ($r['forecast'] ?? 0), 'type' => 'number'];
            $row['lower'] = ['value' => (float) ($r['lower'] ?? 0), 'type' => 'number'];
            $row['upper'] = ['value' => (float) ($r['upper'] ?? 0), 'type' => 'number'];
            $row['record_type'] = $row['actual'] !== null ? 'Actual + Forecast' : 'Forecast';
            $timeline[$date] = $row;
        }
        ksort($timeline);
        $timelineRows = array_values($timeline);
        $timelineSheet = $this->sheet('Daily Demand & Forecast', [
            ['key' => 'date', 'label' => 'Date', 'type' => 'date', 'width' => 14],
            ['key' => 'actual', 'label' => 'Actual Issued Qty', 'type' => 'number'],
            ['key' => 'forecast', 'label' => 'Forecast Qty', 'type' => 'number'],
            ['key' => 'lower', 'label' => 'Lower Bound', 'type' => 'number'],
            ['key' => 'upper', 'label' => 'Upper Bound', 'type' => 'number'],
            ['key' => 'record_type', 'label' => 'Record Type', 'type' => 'text', 'width' => 18],
        ], $timelineRows);

        $monthlyRows = [];
        foreach ($demand['monthly'] ?? [] as $r) {
            $monthlyRows[] = ['ym' => (string) $r['ym'], 'qty' => ['value' => (int) $r['qty'], 'type' => 'int']];
        }
        $weekdayRows = [];
        foreach ($demand['weekday'] ?? [] as $r) {
            $weekdayRows[] = [
                'day' => (string) $r['day'],
                'qty' => ['value' => (int) $r['qty'], 'type' => 'int'],
                'active_days' => ['value' => (int) $r['activeDays'], 'type' => 'int'],
                'avg_per_active_day' => ['value' => (float) $r['avgPerActiveDay'], 'type' => 'number'],
            ];
        }
        $calendarRows = [];
        foreach ($demand['calendar'] ?? [] as $r) {
            $calendarRows[] = [
                'date' => (string) $r['d'],
                'requested_qty' => ['value' => (int) $r['requested_qty'], 'type' => 'int'],
                'request_count' => ['value' => (int) $r['request_count'], 'type' => 'int'],
            ];
        }

        $sheets = [
            $summarySheet,
            $timelineSheet,
            $this->sheet('Monthly Demand', [
                ['key' => 'ym', 'label' => 'Month', 'type' => 'text', 'width' => 12],
                ['key' => 'qty', 'label' => 'Issued Quantity', 'type' => 'int'],
            ], $monthlyRows),
            $this->sheet('Weekday Demand', [
                ['key' => 'day', 'label' => 'Day of Week', 'type' => 'text', 'width' => 14],
                ['key' => 'qty', 'label' => 'Issued Quantity', 'type' => 'int'],
                ['key' => 'active_days', 'label' => 'Active Days', 'type' => 'int'],
                ['key' => 'avg_per_active_day', 'label' => 'Avg per Active Day', 'type' => 'number'],
            ], $weekdayRows),
            $this->sheet('Request Calendar', [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date', 'width' => 14],
                ['key' => 'requested_qty', 'label' => 'Requested Quantity', 'type' => 'int'],
                ['key' => 'request_count', 'label' => 'Request Count', 'type' => 'int'],
            ], $calendarRows),
        ];
        return ['sheets' => $sheets, 'primary' => 1, 'range' => $demand['range'] ?? []];
    }

    /** @param array<string,mixed> $filters */
    private function maintenance(array $filters): array
    {
        $maintenance = $this->analytics->maintenance($filters);
        $k = is_array($maintenance['kpis'] ?? null) ? $maintenance['kpis'] : [];
        $showCost = !array_key_exists('cost', $k) || $k['cost'] !== null;
        $summaryRows = [
            ['metric' => 'Repairs Opened', 'value' => ['value' => (int) ($k['opened'] ?? 0), 'type' => 'int'], 'notes' => 'Repairs opened in the selected period.'],
            ['metric' => 'Repairs Completed', 'value' => ['value' => (int) ($k['completed'] ?? 0), 'type' => 'int'], 'notes' => 'Repairs completed in the selected period.'],
            ['metric' => 'Pending Repairs', 'value' => ['value' => (int) ($k['pending'] ?? 0), 'type' => 'int'], 'notes' => 'Current Requested, In Progress and Awaiting Parts repairs.'],
        ];
        if ($showCost) {
            $summaryRows[] = ['metric' => 'Maintenance Cost (PHP)', 'value' => ['value' => (float) ($k['cost'] ?? 0), 'type' => 'currency'], 'notes' => 'Final cost of repairs completed in the selected period.'];
        }
        $summaryRows[] = ['metric' => 'Average Resolution Days', 'value' => isset($k['avgDays']) && $k['avgDays'] !== null ? ['value' => (float) $k['avgDays'], 'type' => 'number'] : null, 'notes' => 'Average days from open to completion.'];
        $summaryRows[] = ['metric' => 'Repeat-Repair Assets', 'value' => ['value' => (int) ($k['repeatAssets'] ?? 0), 'type' => 'int'], 'notes' => 'Assets with more than one repair in the selected period.'];
        if (isset($k['overdue'])) {
            $summaryRows[] = ['metric' => 'Overdue Repairs', 'value' => ['value' => (int) $k['overdue'], 'type' => 'int'], 'notes' => 'Open repairs past their expected completion date.'];
        }
        $trendRows = [];
        foreach ($maintenance['trend'] ?? [] as $r) {
            $row = [
                'ym' => (string) $r['ym'],
                'opened' => ['value' => (int) ($r['opened'] ?? 0), 'type' => 'int'],
                'completed' => ['value' => (int) ($r['completed'] ?? 0), 'type' => 'int'],
                'pending' => ['value' => (int) ($r['pending'] ?? 0), 'type' => 'int'],
            ];
            if ($showCost) { $row['cost'] = ['value' => (float) ($r['cost'] ?? 0), 'type' => 'currency']; }
            $trendRows[] = $row;
        }
        $categoryRows = [];
        foreach ($maintenance['byCategory'] ?? [] as $r) {
            $row = [
                'category' => (string) ($r['category_name'] ?? 'Unknown'),
                'repairs' => ['value' => (int) ($r['repair_count'] ?? 0), 'type' => 'int'],
            ];
            if ($showCost) { $row['total_cost'] = ['value' => (float) ($r['total_cost'] ?? 0), 'type' => 'currency']; }
            $categoryRows[] = $row;
        }
        $assetRows = [];
        foreach ($maintenance['frequentAssets'] ?? [] as $r) {
            $row = [
                'asset_id' => (string) ($r['asset_id'] ?? ''),
                'product_name' => (string) ($r['product_name'] ?? ''),
                'repairs' => ['value' => (int) ($r['repair_count'] ?? 0), 'type' => 'int'],
            ];
            if ($showCost) { $row['total_cost'] = ['value' => (float) ($r['total_cost'] ?? 0), 'type' => 'currency']; }
            $row['last_repair_at'] = !empty($r['last_repair_at']) ? ['value' => (string) $r['last_repair_at'], 'type' => 'date'] : null;
            $assetRows[] = $row;
        }

        $trendCols = [
            ['key' => 'ym', 'label' => 'Month', 'type' => 'text', 'width' => 12],
            ['key' => 'opened', 'label' => 'Opened', 'type' => 'int'],
            ['key' => 'completed', 'label' => 'Completed', 'type' => 'int'],
            ['key' => 'pending', 'label' => 'Pending', 'type' => 'int'],
        ];
        if ($showCost) { $trendCols[] = ['key' => 'cost', 'label' => 'Cost (PHP)', 'type' => 'currency']; }
        $catCols = [
            ['key' => 'category', 'label' => 'Category', 'type' => 'text', 'width' => 24],
            ['key' => 'repairs', 'label' => 'Repairs', 'type' => 'int'],
        ];
        if ($showCost) { $catCols[] = ['key' => 'total_cost', 'label' => 'Total Cost (PHP)', 'type' => 'currency']; }
        $assetCols = [
            ['key' => 'asset_id', 'label' => 'Asset ID', 'type' => 'text', 'width' => 16],
            ['key' => 'product_name', 'label' => 'Product', 'type' => 'text', 'width' => 28],
            ['key' => 'repairs', 'label' => 'Repairs', 'type' => 'int'],
        ];
        if ($showCost) { $assetCols[] = ['key' => 'total_cost', 'label' => 'Total Cost (PHP)', 'type' => 'currency']; }
        $assetCols[] = ['key' => 'last_repair_at', 'label' => 'Last Repair', 'type' => 'date'];

        $sheets = [
            $this->sheet('Repair Summary', [
                ['key' => 'metric', 'label' => 'Metric', 'type' => 'text', 'width' => 26],
                ['key' => 'value', 'label' => 'Value', 'type' => 'text', 'width' => 18],
                ['key' => 'notes', 'label' => 'Notes', 'type' => 'text', 'wrap' => true, 'width' => 48],
            ], $summaryRows),
            $this->sheet('Repair Trend', $trendCols, $trendRows),
            $this->sheet('Repairs by Category', $catCols, $categoryRows),
            $this->sheet('Frequently Repaired Assets', $assetCols, $assetRows),
        ];
        return ['sheets' => $sheets, 'primary' => 3, 'range' => $maintenance['range'] ?? []];
    }

    /** @param array<string,mixed> $filters */
    private function reorder(array $filters): array
    {
        $reorder = $this->analytics->reorderRows($filters, 100);
        $showCost = (bool) ($reorder['canFinance'] ?? $this->auth->can('finance.view'));
        $rows = [];
        foreach ($reorder['rows'] ?? [] as $r) {
            $row = [
                'product_id' => (string) ($r['productId'] ?? ''),
                'product_name' => (string) ($r['productName'] ?? ''),
                'category_name' => (string) ($r['categoryName'] ?? ''),
                'unit' => (string) ($r['unit'] ?? ''),
                'current_stock' => ['value' => (int) ($r['currentStock'] ?? 0), 'type' => 'int'],
                'avg_daily_demand' => ['value' => (float) ($r['avgDailyDemand'] ?? 0), 'type' => 'number'],
                'forecast_demand' => ['value' => (float) ($r['forecastDemand'] ?? 0), 'type' => 'number'],
                'days_remaining' => isset($r['daysRemaining']) && $r['daysRemaining'] !== null ? ['value' => (float) $r['daysRemaining'], 'type' => 'number'] : null,
                'reorder_point' => ['value' => (int) ($r['reorderPoint'] ?? 0), 'type' => 'int'],
                'suggested_qty' => ['value' => (int) ($r['suggestedQty'] ?? 0), 'type' => 'int'],
            ];
            if ($showCost) {
                $row['estimated_cost'] = ['value' => (float) ($r['estimatedCost'] ?? 0), 'type' => 'currency'];
            }
            $row['projected_stockout_date'] = !empty($r['projectedStockoutDate']) ? ['value' => (string) $r['projectedStockoutDate'], 'type' => 'date'] : null;
            $row['recommended_order_date'] = !empty($r['recommendedOrderDate']) ? ['value' => (string) $r['recommendedOrderDate'], 'type' => 'date'] : null;
            $row['risk'] = (string) ($r['risk'] ?? '');
            $row['action'] = (string) ($r['action'] ?? '');
            $row['explanation'] = (string) ($r['explanation'] ?? '');
            $row['historical_issued'] = ['value' => (int) ($r['historicalIssued'] ?? 0), 'type' => 'int'];
            $row['lead_time_days'] = ['value' => (int) ($r['leadTimeDays'] ?? 0), 'type' => 'int'];
            $row['safety_stock'] = ['value' => (int) ($r['safetyStock'] ?? 0), 'type' => 'int'];
            $rows[] = $row;
        }
        $summary = is_array($reorder['summary'] ?? null) ? $reorder['summary'] : [];
        $methodRows = [
            ['parameter' => 'Lead time days (default)', 'value' => ['value' => (int) ($summary['leadTimeDaysDefault'] ?? 0), 'type' => 'int'], 'notes' => 'Used because per-product lead-time settings are not yet configured.'],
            ['parameter' => 'Safety stock days (default)', 'value' => ['value' => (int) ($summary['safetyDaysDefault'] ?? 0), 'type' => 'int'], 'notes' => 'Used to derive safety stock and the reorder point.'],
            ['parameter' => 'Review period days (default)', 'value' => ['value' => (int) ($summary['reviewDays'] ?? 0), 'type' => 'int'], 'notes' => 'Used in the replenishment target calculation.'],
            ['parameter' => 'Forecast horizon days', 'value' => ['value' => (int) ($summary['horizonDays'] ?? 0), 'type' => 'int'], 'notes' => 'Forecast demand is avg daily demand multiplied by this horizon.'],
            ['parameter' => 'Important note', 'value' => (string) ($summary['note'] ?? ''), 'notes' => 'Review manually before treating any suggestion as a purchasing commitment.'],
        ];
        $cols = [
            ['key' => 'product_id', 'label' => 'Product ID', 'type' => 'text', 'width' => 14],
            ['key' => 'product_name', 'label' => 'Product', 'type' => 'text', 'width' => 28],
            ['key' => 'category_name', 'label' => 'Category', 'type' => 'text', 'width' => 20],
            ['key' => 'unit', 'label' => 'Unit', 'type' => 'text', 'width' => 10],
            ['key' => 'current_stock', 'label' => 'Current Stock', 'type' => 'int'],
            ['key' => 'avg_daily_demand', 'label' => 'Avg Daily Demand', 'type' => 'number'],
            ['key' => 'forecast_demand', 'label' => 'Forecast Demand', 'type' => 'number'],
            ['key' => 'days_remaining', 'label' => 'Days Remaining', 'type' => 'number'],
            ['key' => 'reorder_point', 'label' => 'Reorder Point', 'type' => 'int'],
            ['key' => 'suggested_qty', 'label' => 'Suggested Qty', 'type' => 'int'],
        ];
        if ($showCost) {
            $cols[] = ['key' => 'estimated_cost', 'label' => 'Estimated Cost (PHP)', 'type' => 'currency'];
        }
        $cols = array_merge($cols, [
            ['key' => 'projected_stockout_date', 'label' => 'Projected Stockout', 'type' => 'date'],
            ['key' => 'recommended_order_date', 'label' => 'Recommended Order Date', 'type' => 'date'],
            ['key' => 'risk', 'label' => 'Risk', 'type' => 'text', 'width' => 16],
            ['key' => 'action', 'label' => 'Action', 'type' => 'text', 'wrap' => true, 'width' => 42],
            ['key' => 'explanation', 'label' => 'Explanation', 'type' => 'text', 'wrap' => true, 'width' => 56],
            ['key' => 'historical_issued', 'label' => 'Historical Issued', 'type' => 'int'],
            ['key' => 'lead_time_days', 'label' => 'Lead Time Days', 'type' => 'int'],
            ['key' => 'safety_stock', 'label' => 'Safety Stock', 'type' => 'int'],
        ]);
        $sheets = [
            $this->sheet('Reorder Recommendations', $cols, $rows),
            $this->sheet('Methodology', [
                ['key' => 'parameter', 'label' => 'Parameter', 'type' => 'text', 'width' => 28],
                ['key' => 'value', 'label' => 'Value', 'type' => 'text', 'width' => 50],
                ['key' => 'notes', 'label' => 'Notes', 'type' => 'text', 'wrap' => true, 'width' => 52],
            ], $methodRows),
        ];
        return ['sheets' => $sheets, 'primary' => 0, 'range' => $reorder['range'] ?? []];
    }

    /** @param array<string,mixed> $filters */
    private function financial(array $filters): array
    {
        $financial = $this->analytics->financial($filters);

        $kpiRows = [];
        foreach (($financial['kpis'] ?? []) as $k) {
            $money = (bool) ($k['money'] ?? false);
            $value = $k['value'] ?? null;
            $valueType = $money ? 'currency' : (is_int($value) || (is_float($value) && floor((float)$value) === (float)$value) ? 'int' : 'number');
            $previous = $k['previous'] === null ? null : ['value' => $k['previous'], 'type' => $money ? 'currency' : 'number'];
            $change = $k['change'] === null ? null : ['value' => round((float) $k['change'] / 100, 6), 'type' => 'percent'];
            $kpiRows[] = [
                'metric' => (string) ($k['label'] ?? ''),
                'value' => ['value' => $value, 'type' => $valueType],
                'previous' => $previous,
                'change_percent' => $change,
                'direction' => (string) ($k['direction'] ?? 'flat'),
                'unit' => (string) ($k['unit'] ?? ''),
                'context' => (string) ($k['tooltip'] ?? ''),
            ];
        }

        $spendRows = [];
        foreach (($financial['spendingTrend'] ?? []) as $r) {
            $spendRows[] = [
                'period' => (string) ($r['period'] ?? ''),
                'acquisition' => ['value' => (float) ($r['acquisition'] ?? 0), 'type' => 'currency'],
                'procurement' => ['value' => (float) ($r['procurement'] ?? 0), 'type' => 'currency'],
            ];
        }

        $maintRows = [];
        foreach (($financial['maintenanceTrend'] ?? []) as $r) {
            $maintRows[] = [
                'period' => (string) ($r['period'] ?? ''),
                'cost' => ['value' => (float) ($r['cost'] ?? 0), 'type' => 'currency'],
                'repairs' => ['value' => (int) ($r['repairs'] ?? 0), 'type' => 'int'],
            ];
        }

        $catRows = [];
        foreach (($financial['valueByCategory'] ?? []) as $r) {
            $catRows[] = [
                'category' => (string) ($r['category_name'] ?? ''),
                'asset_count' => ['value' => (int) ($r['asset_count'] ?? 0), 'type' => 'int'],
                'total_value' => ['value' => (float) ($r['total_value'] ?? 0), 'type' => 'currency'],
            ];
        }

        $deptRows = [];
        foreach (($financial['departmentAllocation'] ?? []) as $r) {
            $deptRows[] = [
                'department' => (string) ($r['department_name'] ?? ''),
                'asset_count' => ['value' => (int) ($r['asset_count'] ?? 0), 'type' => 'int'],
                'total_value' => ['value' => (float) ($r['total_value'] ?? 0), 'type' => 'currency'],
            ];
        }

        $expRows = [];
        foreach (($financial['mostExpensiveAssets'] ?? []) as $r) {
            $expRows[] = [
                'asset_id' => (string) ($r['asset_id'] ?? ''),
                'product_name' => (string) ($r['product_name'] ?? ''),
                'repair_count' => ['value' => (int) ($r['repair_count'] ?? 0), 'type' => 'int'],
                'total_cost' => ['value' => (float) ($r['total_cost'] ?? 0), 'type' => 'currency'],
                'last_maintenance_at' => !empty($r['last_maintenance_at']) ? ['value' => (string) $r['last_maintenance_at'], 'type' => 'date'] : null,
            ];
        }

        $replRows = [];
        foreach (($financial['replacementCandidates'] ?? []) as $r) {
            $replRows[] = [
                'asset_id' => (string) ($r['assetId'] ?? ''),
                'product_name' => (string) ($r['productName'] ?? ''),
                'category_name' => (string) ($r['categoryName'] ?? ''),
                'condition' => (string) ($r['condition'] ?? ''),
                'status' => (string) ($r['status'] ?? ''),
                'purchase_date' => !empty($r['purchaseDate']) ? ['value' => (string) $r['purchaseDate'], 'type' => 'date'] : null,
                'warranty_end' => !empty($r['warrantyEnd']) ? ['value' => (string) $r['warrantyEnd'], 'type' => 'date'] : null,
                'unit_cost' => ['value' => (float) ($r['unitCost'] ?? 0), 'type' => 'currency'],
                'repair_count' => ['value' => (int) ($r['repairCount'] ?? 0), 'type' => 'int'],
                'total_repair_cost' => ['value' => (float) ($r['totalRepairCost'] ?? 0), 'type' => 'currency'],
            ];
        }

        $insightRows = [];
        foreach (($financial['insights'] ?? []) as $item) {
            $insightRows[] = [
                'tone' => (string) ($item['tone'] ?? 'info'),
                'title' => (string) ($item['title'] ?? ''),
                'message' => (string) ($item['message'] ?? ''),
                'action' => (string) ($item['action'] ?? ''),
            ];
        }

        $sheets = [
            $this->sheet('Financial Summary', [
                ['key' => 'metric', 'label' => 'Metric', 'type' => 'text', 'width' => 28],
                ['key' => 'value', 'label' => 'Value', 'type' => 'number'],
                ['key' => 'previous', 'label' => 'Previous Period', 'type' => 'number'],
                ['key' => 'change_percent', 'label' => 'Change %', 'type' => 'percent'],
                ['key' => 'direction', 'label' => 'Direction', 'type' => 'text'],
                ['key' => 'unit', 'label' => 'Unit', 'type' => 'text'],
                ['key' => 'context', 'label' => 'Context', 'type' => 'text', 'wrap' => true, 'width' => 46],
            ], $kpiRows),
            $this->sheet('Spending Trends', [
                ['key' => 'period', 'label' => 'Month', 'type' => 'text', 'width' => 12],
                ['key' => 'acquisition', 'label' => 'Asset Acquisition (PHP)', 'type' => 'currency'],
                ['key' => 'procurement', 'label' => 'Procurement Spending (PHP)', 'type' => 'currency'],
            ], $spendRows),
            $this->sheet('Maintenance Expense Trend', [
                ['key' => 'period', 'label' => 'Month', 'type' => 'text', 'width' => 12],
                ['key' => 'cost', 'label' => 'Maintenance Cost (PHP)', 'type' => 'currency'],
                ['key' => 'repairs', 'label' => 'Completed Repairs', 'type' => 'int'],
            ], $maintRows),
            $this->sheet('Asset Value by Category', [
                ['key' => 'category', 'label' => 'Category', 'type' => 'text', 'width' => 24],
                ['key' => 'asset_count', 'label' => 'Asset Count', 'type' => 'int'],
                ['key' => 'total_value', 'label' => 'Acquisition Value (PHP)', 'type' => 'currency'],
            ], $catRows),
            $this->sheet('Department Asset Allocation', [
                ['key' => 'department', 'label' => 'Department', 'type' => 'text', 'width' => 24],
                ['key' => 'asset_count', 'label' => 'Asset Count', 'type' => 'int'],
                ['key' => 'total_value', 'label' => 'Acquisition Value (PHP)', 'type' => 'currency'],
            ], $deptRows),
            $this->sheet('Most Expensive to Maintain', [
                ['key' => 'asset_id', 'label' => 'Asset ID', 'type' => 'text', 'width' => 16],
                ['key' => 'product_name', 'label' => 'Product', 'type' => 'text', 'width' => 28],
                ['key' => 'repair_count', 'label' => 'Repairs', 'type' => 'int'],
                ['key' => 'total_cost', 'label' => 'Total Repair Cost (PHP)', 'type' => 'currency'],
                ['key' => 'last_maintenance_at', 'label' => 'Last Maintenance', 'type' => 'date'],
            ], $expRows),
            $this->sheet('Replacement Candidates', [
                ['key' => 'asset_id', 'label' => 'Asset ID', 'type' => 'text', 'width' => 16],
                ['key' => 'product_name', 'label' => 'Product', 'type' => 'text', 'width' => 24],
                ['key' => 'category_name', 'label' => 'Category', 'type' => 'text', 'width' => 20],
                ['key' => 'condition', 'label' => 'Condition', 'type' => 'text'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'text'],
                ['key' => 'purchase_date', 'label' => 'Purchase Date', 'type' => 'date'],
                ['key' => 'warranty_end', 'label' => 'Warranty End', 'type' => 'date'],
                ['key' => 'unit_cost', 'label' => 'Recorded Unit Cost (PHP)', 'type' => 'currency'],
                ['key' => 'repair_count', 'label' => 'Repair Count', 'type' => 'int'],
                ['key' => 'total_repair_cost', 'label' => 'Total Repair Cost (PHP)', 'type' => 'currency'],
            ], $replRows),
            $this->sheet('Financial Insights', [
                ['key' => 'tone', 'label' => 'Tone', 'type' => 'text', 'width' => 12],
                ['key' => 'title', 'label' => 'Title', 'type' => 'text', 'width' => 32],
                ['key' => 'message', 'label' => 'Message', 'type' => 'text', 'wrap' => true, 'width' => 60],
                ['key' => 'action', 'label' => 'Recommended Action', 'type' => 'text', 'wrap' => true, 'width' => 46],
            ], $insightRows),
        ];
        return ['sheets' => $sheets, 'primary' => 0, 'range' => $financial['range'] ?? []];
    }

    /** @param array<string,mixed> $filters */
    private function insights(array $filters): array
    {
        $insights = $this->analytics->insights($filters);
        $rows = [];
        foreach ($insights['items'] ?? [] as $item) {
            $rows[] = [
                'tone' => (string) ($item['tone'] ?? 'info'),
                'title' => (string) ($item['title'] ?? ''),
                'message' => (string) ($item['message'] ?? ''),
                'action' => (string) ($item['action'] ?? ''),
                'link' => (string) ($item['link'] ?? ''),
            ];
        }
        $sheets = [
            $this->sheet('Insights', [
                ['key' => 'tone', 'label' => 'Tone', 'type' => 'text', 'width' => 12],
                ['key' => 'title', 'label' => 'Title', 'type' => 'text', 'width' => 32],
                ['key' => 'message', 'label' => 'Message', 'type' => 'text', 'wrap' => true, 'width' => 60],
                ['key' => 'action', 'label' => 'Recommended Action', 'type' => 'text', 'wrap' => true, 'width' => 46],
                ['key' => 'link', 'label' => 'Related Location', 'type' => 'text', 'width' => 30],
            ], $rows),
        ];
        return ['sheets' => $sheets, 'primary' => 0, 'range' => $insights['range'] ?? []];
    }

    /** @param array<string,mixed> $inventory */
    private function stockMovementSheet(array $inventory): array
    {
        $rows = [];
        foreach ($inventory['movementTrend'] ?? [] as $r) {
            $rows[] = [
                'period' => (string) $r['period'],
                'received' => ['value' => (int) ($r['received'] ?? 0), 'type' => 'int'],
                'issued' => ['value' => (int) ($r['issued'] ?? 0), 'type' => 'int'],
                'returned' => ['value' => (int) ($r['returned'] ?? 0), 'type' => 'int'],
                'net' => ['value' => (int) ($r['net'] ?? 0), 'type' => 'int'],
            ];
        }
        return $this->sheet('Stock Movement', [
            ['key' => 'period', 'label' => 'Month', 'type' => 'text', 'width' => 12],
            ['key' => 'received', 'label' => 'Received', 'type' => 'int'],
            ['key' => 'issued', 'label' => 'Issued', 'type' => 'int'],
            ['key' => 'returned', 'label' => 'Returned', 'type' => 'int'],
            ['key' => 'net', 'label' => 'Net Movement', 'type' => 'int'],
        ], $rows);
    }

    /** @param array<string,mixed> $inventory */
    private function inventoryStatusSheet(array $inventory): array
    {
        $rows = [];
        foreach ($inventory['statusDistribution'] ?? [] as $r) {
            $rows[] = [
                'label' => (string) ($r['label'] ?? 'Unknown'),
                'value' => ['value' => (int) ($r['value'] ?? 0), 'type' => 'int'],
            ];
        }
        return $this->sheet('Inventory Status', [
            ['key' => 'label', 'label' => 'Status / Supply Group', 'type' => 'text', 'width' => 24],
            ['key' => 'value', 'label' => 'Count', 'type' => 'int'],
        ], $rows);
    }

    /** @param array<string,mixed> $inventory */
    private function topRequestedSheet(array $inventory): array
    {
        $rows = [];
        foreach ($inventory['topRequested'] ?? [] as $r) {
            $rows[] = [
                'name' => (string) ($r['name'] ?? ''),
                'category_name' => (string) ($r['category_name'] ?? ''),
                'request_count' => ['value' => (int) ($r['request_count'] ?? 0), 'type' => 'int'],
                'requested_qty' => ['value' => (int) ($r['requested_qty'] ?? 0), 'type' => 'int'],
                'approved_qty' => ['value' => (int) ($r['approved_qty'] ?? 0), 'type' => 'int'],
            ];
        }
        return $this->sheet('Top Requested Products', [
            ['key' => 'name', 'label' => 'Product', 'type' => 'text', 'width' => 30],
            ['key' => 'category_name', 'label' => 'Category', 'type' => 'text', 'width' => 22],
            ['key' => 'request_count', 'label' => 'Requests', 'type' => 'int'],
            ['key' => 'requested_qty', 'label' => 'Requested Qty', 'type' => 'int'],
            ['key' => 'approved_qty', 'label' => 'Approved / Fulfilled Qty', 'type' => 'int'],
        ], $rows);
    }

    /** @param array<string,mixed> $inventory */
    private function departmentConsumptionSheet(array $inventory): array
    {
        $rows = [];
        foreach ($inventory['departmentConsumption'] ?? [] as $r) {
            $rows[] = [
                'department_name' => (string) ($r['department_name'] ?? ''),
                'issued_qty' => ['value' => (int) ($r['issued_qty'] ?? 0), 'type' => 'int'],
                'issuance_count' => ['value' => (int) ($r['issuance_count'] ?? 0), 'type' => 'int'],
            ];
        }
        return $this->sheet('Department Consumption', [
            ['key' => 'department_name', 'label' => 'Department', 'type' => 'text', 'width' => 28],
            ['key' => 'issued_qty', 'label' => 'Issued Quantity', 'type' => 'int'],
            ['key' => 'issuance_count', 'label' => 'Issuance Count', 'type' => 'int'],
        ], $rows);
    }

    /**
     * @param array<string,mixed> $filters
     * @param array<string,mixed> $range
     */
    private function reportInfoSheet(string $dataset, string $format, array $filters, array $range, DateTimeImmutable $generatedAt): array
    {
        $horizon = $filters['horizon'] !== '' ? (int) $filters['horizon'] : 30;
        $rows = [
            ['field' => 'Report', 'value' => self::DATASETS[$dataset], 'details' => 'Workspace: ' . $dataset],
            ['field' => 'Generated At', 'value' => ['value' => $generatedAt->format('Y-m-d H:i:s'), 'type' => 'datetime'], 'details' => 'Server time'],
            ['field' => 'Period Start', 'value' => !empty($range['start']) ? ['value' => (string) $range['start'], 'type' => 'date'] : null, 'details' => 'Inclusive start of the analyzed period'],
            ['field' => 'Period End', 'value' => !empty($range['end']) ? ['value' => (string) $range['end'], 'type' => 'date'] : null, 'details' => 'Inclusive end of the analyzed period'],
            ['field' => 'Previous Period Start', 'value' => !empty($range['previousStart']) ? ['value' => (string) $range['previousStart'], 'type' => 'date'] : null, 'details' => 'Comparison window'],
            ['field' => 'Previous Period End', 'value' => !empty($range['previousEnd']) ? ['value' => (string) $range['previousEnd'], 'type' => 'date'] : null, 'details' => 'Comparison window'],
            ['field' => 'Product Filter', 'value' => $filters['product_id'] !== '' ? $filters['product_id'] : 'All / default product', 'details' => 'Only demand forecasting scopes the series to a single product'],
            ['field' => 'Forecast Horizon', 'value' => $horizon . ' days', 'details' => 'Forecast demand/reorder horizon'],
            ['field' => 'Currency', 'value' => 'PHP', 'details' => 'Philippine peso formatting in the Excel workbook'],
            ['field' => 'Source', 'value' => 'ITAMS recorded transactions', 'details' => 'Completed issuances, accepted receipts, requests, repairs and current supply balances'],
            ['field' => 'Format', 'value' => strtoupper($format), 'details' => 'Server-generated export; no browser scraping used'],
            ['field' => 'Forecast Note', 'value' => 'Statistical estimate from historical records', 'details' => 'Lead time and safety stock use defaults where per-product replenishment settings are unavailable'],
        ];
        return $this->sheet('Report Info', [
            ['key' => 'field', 'label' => 'Field', 'type' => 'text', 'width' => 24],
            ['key' => 'value', 'label' => 'Value', 'type' => 'text', 'width' => 28],
            ['key' => 'details', 'label' => 'Details', 'type' => 'text', 'wrap' => true, 'width' => 56],
        ], $rows);
    }

    /**
     * @param list<array<string,mixed>> $columns
     * @param list<array<string,mixed>> $rows
     * @return array{name:string,columns:list<array<string,mixed>>,rows:list<array<string,mixed>>}
     */
    private function sheet(string $name, array $columns, array $rows): array
    {
        return ['name' => $name, 'columns' => $columns, 'rows' => array_values($rows)];
    }
}
