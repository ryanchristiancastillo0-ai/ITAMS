<?php
declare(strict_types=1);

namespace Itams\Services\Analytics\Export;

use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;

/** Shared cell helpers for the CSV and XLSX writers (typed cells, formula protection, Excel dates). */
final class ExportCell
{
    /**
     * A sheet cell is either a scalar or ['value' => scalar, 'type' => int|number|currency|percent|date|datetime|text].
     *
     * @return array{0:mixed,1:string}
     */
    public static function parts(mixed $cell, string $defaultType): array
    {
        if (is_array($cell) && array_key_exists('value', $cell)) {
            return [$cell['value'], (string) ($cell['type'] ?? $defaultType)];
        }
        return [$cell, $defaultType];
    }

    /** Strings that spreadsheet apps may evaluate as formulas unless neutralised. */
    public static function looksLikeFormula(string $value): bool
    {
        if ($value === '') {
            return false;
        }
        // Legitimate plain numbers (including negative numbers such as -12.50) are never formulas.
        if (preg_match('/^-?\d+(?:\.\d+)?$/', $value) === 1) {
            return false;
        }
        return preg_match('/^[=+\-@\t\r]/', $value) === 1;
    }

    /** Neutralise a text cell for CSV by prefixing an apostrophe when it could be evaluated as a formula. */
    public static function csvText(string $value): string
    {
        return self::looksLikeFormula($value) ? "'" . $value : $value;
    }

    /** Remove control characters that are illegal in XML 1.0 and normalise invalid UTF-8. */
    public static function xmlText(string $value): string
    {
        if (function_exists('mb_scrub')) {
            $value = mb_scrub($value, 'UTF-8');
        }
        $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $value);
        return $clean ?? $value;
    }

    public static function isNumeric(mixed $value): bool
    {
        return is_int($value) || is_float($value) || (is_string($value) && is_numeric(trim($value)));
    }

    /** Excel serial date (days since 1899-12-30 in the 1900 date system). Null when the value is not a valid date. */
    public static function excelDate(mixed $value, string $type): ?float
    {
        $utc = new DateTimeZone('UTC');
        if ($value instanceof DateTimeInterface) {
            $dt = DateTimeImmutable::createFromInterface($value)->setTimezone($utc);
        } else {
            $raw = trim((string) $value);
            if ($raw === '') {
                return null;
            }
            $format = $type === 'datetime' ? '!Y-m-d H:i:s' : '!Y-m-d';
            $dt = DateTimeImmutable::createFromFormat($format, $raw, $utc);
            if ($dt === false) {
                // Tolerate ISO-8601 datetime strings from the API (e.g. 2026-12-25 09:30:00 from the clock helper).
                $dt = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', substr($raw, 0, 19), $utc);
                if ($dt === false) {
                    return null;
                }
            }
        }
        $base = new DateTimeImmutable('1899-12-30 00:00:00', $utc);
        $seconds = (float) $dt->format('U') - (float) $base->format('U');
        return $seconds / 86400;
    }
}
