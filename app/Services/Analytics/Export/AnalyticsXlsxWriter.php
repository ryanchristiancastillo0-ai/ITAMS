<?php
declare(strict_types=1);

namespace Itams\Services\Analytics\Export;

use RuntimeException;
use Throwable;
use ZipArchive;

/**
 * Minimal, dependency-free Office Open XML (.xlsx) writer built on ZipArchive.
 * Supported: multiple worksheets, bold coloured header row, frozen header, auto-filter, sized columns,
 * explicit inline string cells, numeric/date/currency/percentage styles. No macros, no external links.
 * The generated file is written to a private system temp path and the caller owns/deletes it.
 */
final class AnalyticsXlsxWriter
{
    private const MAX_ROWS = 1048576;
    private const MAX_COLS = 16384;

    /**
     * @param list<array{name:string,columns:list<array<string,mixed>>,rows:list<array<string,mixed>>}> $sheets
     * @return string absolute path to the temporary .xlsx file
     */
    public function write(array $sheets): string
    {
        if (!class_exists(ZipArchive::class)) {
            throw new RuntimeException('The PHP zip extension (ZipArchive) is required for Excel export.');
        }
        $sheets = array_values($sheets);
        if ($sheets === []) {
            throw new RuntimeException('No worksheets to export.');
        }
        $path = tempnam(sys_get_temp_dir(), 'itams-xlsx-');
        if ($path === false) {
            throw new RuntimeException('Could not create a temporary file for the Excel export.');
        }
        $zip = new ZipArchive();
        try {
            if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new RuntimeException('Could not open the Excel package for writing.');
            }
            $used = [];
            $names = [];
            $worksheetParts = '';
            $workbookSheets = '';
            $workbookRels = '';
            $contentOverrides = '';
            $titles = '';
            foreach ($sheets as $i => $sheet) {
                $index = $i + 1;
                $name = $this->uniqueSheetName((string) ($sheet['name'] ?? ('Sheet' . $index)), $used);
                $names[] = $name;
                $xml = $this->worksheetXml($sheet);
                $zip->addFromString('xl/worksheets/sheet' . $index . '.xml', $xml);
                $workbookSheets .= '<sheet name="' . $this->attr($name) . '" sheetId="' . $index . '" r:id="rId' . $index . '"/>';
                $workbookRels .= '<Relationship Id="rId' . $index . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $index . '.xml"/>';
                $contentOverrides .= '<Override PartName="/xl/worksheets/sheet' . $index . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
                $titles .= '<vt:lpstr>' . $this->text($name) . '</vt:lpstr>';
            }
            $count = count($sheets);
            $stylesId = $count + 1;
            $workbookRels .= '<Relationship Id="rId' . $stylesId . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';

            $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                . '<Default Extension="xml" ContentType="application/xml"/>'
                . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                . $contentOverrides
                . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
                . '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
                . '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
                . '</Types>');

            $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
                . '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
                . '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
                . '</Relationships>');

            $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                . '<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>'
                . '<sheets>' . $workbookSheets . '</sheets>'
                . '<calcPr calcId="191029" fullCalcOnLoad="1"/>'
                . '</workbook>');

            $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                . $workbookRels
                . '</Relationships>');

            $zip->addFromString('xl/styles.xml', $this->stylesXml());

            $created = gmdate('Y-m-d\TH:i:s\Z');
            $zip->addFromString('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
                . '<dc:title>ITAMS Analytics Export</dc:title><dc:creator>ITAMS</dc:creator><cp:lastModifiedBy>ITAMS</cp:lastModifiedBy>'
                . '<dcterms:created xsi:type="dcterms:W3CDTF">' . $created . '</dcterms:created>'
                . '<dcterms:modified xsi:type="dcterms:W3CDTF">' . $created . '</dcterms:modified>'
                . '</cp:coreProperties>');

            $zip->addFromString('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
                . '<Application>ITAMS Analytics</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop>'
                . '<HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>' . $count . '</vt:i4></vt:variant></vt:vector></HeadingPairs>'
                . '<TitlesOfParts><vt:vector size="' . $count . '" baseType="lpstr">' . $titles . '</vt:vector></TitlesOfParts>'
                . '<LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0300</AppVersion>'
                . '</Properties>');

            if (!$zip->close()) {
                throw new RuntimeException('Could not finalise the Excel package.');
            }
            return $path;
        } catch (Throwable $e) {
            try {
                $zip->close();
            } catch (Throwable) {
                // ignore close errors while unwinding
            }
            @unlink($path);
            throw $e;
        }
    }

    /** @param array<string,mixed> $sheet */
    private function worksheetXml(array $sheet): string
    {
        $columns = array_values($sheet['columns'] ?? []);
        if ($columns === []) {
            $columns = [['key' => 'value', 'label' => 'Value', 'type' => 'text']];
        }
        $columns = array_slice($columns, 0, self::MAX_COLS);
        $rows = array_values($sheet['rows'] ?? []);
        $rows = array_slice($rows, 0, self::MAX_ROWS - 1);
        $colCount = count($columns);
        $lastCol = $this->colLetter($colCount - 1);
        $lastDataRow = count($rows) + 1;
        $dimension = 'A1:' . $lastCol . max(1, $lastDataRow);

        $widths = $this->columnWidths($columns, $rows);
        $colsXml = '';
        foreach ($widths as $i => $width) {
            $n = $i + 1;
            $colsXml .= '<col min="' . $n . '" max="' . $n . '" width="' . number_format($width, 1, '.', '') . '" customWidth="1"/>';
        }

        $sheetData = '<row r="1">';
        foreach ($columns as $i => $column) {
            $label = (string) ($column['label'] ?? $column['key'] ?? '');
            $sheetData .= $this->inlineStringCell($this->colLetter($i) . '1', $label, 1);
        }
        $sheetData .= '</row>';

        foreach ($rows as $r => $row) {
            $rowNumber = $r + 2;
            $rowXml = '';
            foreach ($columns as $i => $column) {
                $key = (string) $column['key'];
                $cell = $row[$key] ?? null;
                [$value, $type] = ExportCell::parts($cell, (string) ($column['type'] ?? 'text'));
                if ($value === null || $value === '') {
                    continue;
                }
                $wrap = !empty($column['wrap']);
                $rowXml .= $this->cellXml($this->colLetter($i) . $rowNumber, $value, $type, $wrap);
            }
            $sheetData .= '<row r="' . $rowNumber . '">' . $rowXml . '</row>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . '<dimension ref="' . $dimension . '"/>'
            . '<sheetViews><sheetView workbookViewId="0">'
            . '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
            . '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
            . '</sheetView></sheetViews>'
            . '<sheetFormatPr defaultRowHeight="15"/>'
            . '<cols>' . $colsXml . '</cols>'
            . '<sheetData>' . $sheetData . '</sheetData>'
            . '<autoFilter ref="A1:' . $lastCol . '1"/>'
            . '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
            . '</worksheet>';
    }

    /** @param list<array<string,mixed>> $columns @param list<array<string,mixed>> $rows @return list<float> */
    private function columnWidths(array $columns, array $rows): array
    {
        $widths = [];
        foreach ($columns as $i => $column) {
            $key = (string) $column['key'];
            $max = $this->textLength((string) ($column['label'] ?? $key));
            foreach ($rows as $row) {
                $cell = $row[$key] ?? null;
                [$value, $type] = ExportCell::parts($cell, (string) ($column['type'] ?? 'text'));
                if ($value === null) {
                    continue;
                }
                if ($type === 'date') {
                    $len = 10;
                } elseif ($type === 'datetime') {
                    $len = 19;
                } elseif (is_bool($value)) {
                    $len = 3;
                } elseif (is_scalar($value)) {
                    $len = $this->textLength((string) $value);
                } else {
                    $len = 8;
                }
                $max = max($max, $len);
            }
            $width = min(50.0, max(10.0, $max + 2.0));
            if (isset($column['width']) && is_numeric($column['width'])) {
                $width = min(80.0, max(8.0, (float) $column['width']));
            }
            $widths[$i] = $width;
        }
        return $widths;
    }

    private function cellXml(string $ref, mixed $value, string $type, bool $wrap): string
    {
        switch ($type) {
            case 'int':
                if (ExportCell::isNumeric($value)) {
                    return '<c r="' . $ref . '" s="2"><v>' . (string) (int) round((float) $value) . '</v></c>';
                }
                break;
            case 'number':
            case 'currency':
            case 'percent':
                if (ExportCell::isNumeric($value)) {
                    $style = $type === 'currency' ? '4' : ($type === 'percent' ? '5' : '3');
                    return '<c r="' . $ref . '" s="' . $style . '"><v>' . $this->numeric((float) $value) . '</v></c>';
                }
                break;
            case 'date':
            case 'datetime':
                $serial = ExportCell::excelDate($value, $type);
                if ($serial !== null) {
                    $style = $type === 'date' ? '6' : '7';
                    return '<c r="' . $ref . '" s="' . $style . '"><v>' . $this->numeric($serial) . '</v></c>';
                }
                break;
            default:
                break;
        }
        // Explicit inline string cell: never written as a formula even when the text starts with = + - @.
        return $this->inlineStringCell($ref, $this->cellText($value), $wrap ? '8' : '0');
    }

    private function inlineStringCell(string $ref, string $value, int|string $style): string
    {
        return '<c r="' . $ref . '" s="' . $style . '" t="inlineStr"><is><t xml:space="preserve">' . $this->text($value) . '</t></is></c>';
    }

    private function cellText(mixed $value): string
    {
        if (is_bool($value)) {
            return $value ? 'Yes' : 'No';
        }
        if (is_scalar($value)) {
            return (string) $value;
        }
        return '';
    }

    private function numeric(float $value): string
    {
        if (is_nan($value) || is_infinite($value)) {
            return '0';
        }
        if (abs($value) < 1e-12) {
            return '0';
        }
        $formatted = rtrim(rtrim(number_format($value, 10, '.', ''), '0'), '.');
        return $formatted === '-0' || $formatted === '' ? '0' : $formatted;
    }

    private function stylesXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . '<numFmts count="6">'
            . '<numFmt numFmtId="164" formatCode="#,##0"/>'
            . '<numFmt numFmtId="165" formatCode="#,##0.00"/>'
            . '<numFmt numFmtId="166" formatCode="&quot;PHP&quot; #,##0.00"/>'
            . '<numFmt numFmtId="167" formatCode="0.0%"/>'
            . '<numFmt numFmtId="168" formatCode="yyyy-mm-dd"/>'
            . '<numFmt numFmtId="169" formatCode="yyyy-mm-dd hh:mm:ss"/>'
            . '</numFmts>'
            . '<fonts count="2">'
            . '<font><sz val="11"/><color rgb="FF171A21"/><name val="Calibri"/><family val="2"/></font>'
            . '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>'
            . '</fonts>'
            . '<fills count="3">'
            . '<fill><patternFill patternType="none"/></fill>'
            . '<fill><patternFill patternType="gray125"/></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="FF2563D9"/><bgColor indexed="64"/></patternFill></fill>'
            . '</fills>'
            . '<borders count="2">'
            . '<border><left/><right/><top/><bottom/><diagonal/></border>'
            . '<border>'
            . '<left style="thin"><color rgb="FFD4DAE2"/></left><right style="thin"><color rgb="FFD4DAE2"/></right>'
            . '<top style="thin"><color rgb="FFD4DAE2"/></top><bottom style="thin"><color rgb="FFD4DAE2"/></bottom><diagonal/>'
            . '</border>'
            . '</borders>'
            . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            . '<cellXfs count="9">'
            . '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            . '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>'
            . '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
            . '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
            . '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
            . '<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
            . '<xf numFmtId="168" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
            . '<xf numFmtId="169" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
            . '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
            . '</cellXfs>'
            . '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
            . '</styleSheet>';
    }

    /** @param array<string,true> $used */
    private function uniqueSheetName(string $raw, array &$used): string
    {
        $name = str_replace(['[', ']', ':', '*', '?', '/', '\\'], ' ', $raw);
        $name = trim((string) preg_replace('/\s+/', ' ', $name));
        $name = trim($name, " '");
        if ($name === '') {
            $name = 'Sheet';
        }
        if (function_exists('mb_substr')) {
            $name = mb_substr($name, 0, 31, 'UTF-8');
        } else {
            $name = substr($name, 0, 31);
        }
        $base = $name;
        $n = 2;
        while (isset($used[strtolower($name)])) {
            $suffix = ' (' . $n . ')';
            $cut = 31 - strlen($suffix);
            $prefix = function_exists('mb_substr') ? mb_substr($base, 0, max(1, $cut), 'UTF-8') : substr($base, 0, max(1, $cut));
            $name = rtrim($prefix) . $suffix;
            $n++;
        }
        $used[strtolower($name)] = true;
        return $name;
    }

    private function colLetter(int $index): string
    {
        $index++;
        $letters = '';
        while ($index > 0) {
            $mod = ($index - 1) % 26;
            $letters = chr(65 + $mod) . $letters;
            $index = intdiv($index - 1, 26);
        }
        return $letters;
    }

    private function textLength(string $value): int
    {
        return function_exists('mb_strlen') ? (int) mb_strlen($value, 'UTF-8') : strlen($value);
    }

    private function text(string $value): string
    {
        return htmlspecialchars(ExportCell::xmlText($value), ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    private function attr(string $value): string
    {
        return $this->text($value);
    }
}
