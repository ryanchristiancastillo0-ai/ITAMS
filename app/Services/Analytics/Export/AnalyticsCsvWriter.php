<?php
declare(strict_types=1);

namespace Itams\Services\Analytics\Export;

use RuntimeException;

/**
 * Streams one worksheet as UTF-8 CSV with a BOM. Uses PHP's fputcsv so quoting/embedded newlines are correct.
 * Text cells are protected against spreadsheet formula injection; numeric/date/currency cells stay machine-readable
 * and negative numbers are preserved as numbers.
 */
final class AnalyticsCsvWriter
{
    /**
     * @param resource $stream writable stream (for example php://output)
     * @param array{name:string,columns:list<array<string,mixed>>,rows:list<array<string,mixed>>} $sheet
     */
    public function write($stream, array $sheet): void
    {
        if (!is_resource($stream)) {
            throw new RuntimeException('CSV output stream is not writable.');
        }
        $columns = array_values($sheet['columns'] ?? []);
        fwrite($stream, "\xEF\xBB\xBF");
        fputcsv($stream, array_map(static fn (array $c): string => (string) ($c['label'] ?? $c['key'] ?? ''), $columns), ',', '"', '');

        foreach ($sheet['rows'] ?? [] as $row) {
            $line = [];
            foreach ($columns as $column) {
                $key = (string) $column['key'];
                $cell = $row[$key] ?? null;
                [$value, $type] = ExportCell::parts($cell, (string) ($column['type'] ?? 'text'));
                $line[] = $this->format($value, $type);
            }
            fputcsv($stream, $line, ',', '"', '');
        }
    }

    private function format(mixed $value, string $type): string
    {
        if ($value === null) {
            return '';
        }
        switch ($type) {
            case 'int':
                return ExportCell::isNumeric($value) ? (string) (int) round((float) $value) : ExportCell::csvText((string) $value);
            case 'number':
                return ExportCell::isNumeric($value) ? $this->decimal((float) $value, 4) : ExportCell::csvText((string) $value);
            case 'currency':
                return ExportCell::isNumeric($value) ? $this->decimal((float) $value, 2) : ExportCell::csvText((string) $value);
            case 'percent':
                // Stored as a fraction in the workbook (0.052); CSV shows percentage points (5.2) as a number.
                return ExportCell::isNumeric($value) ? $this->decimal((float) $value * 100, 2) : ExportCell::csvText((string) $value);
            case 'date':
                return ExportCell::csvText((string) $value);
            default:
                return ExportCell::csvText((string) $value);
        }
    }

    private function decimal(float $value, int $decimals): string
    {
        $formatted = number_format($value, $decimals, '.', '');
        $trimmed = rtrim(rtrim($formatted, '0'), '.');
        // Never emit "-0" (and keep a real zero as "0").
        if ($trimmed === '-0' || $trimmed === '') {
            return '0';
        }
        return $trimmed;
    }
}
