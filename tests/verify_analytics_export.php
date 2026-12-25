<?php
declare(strict_types=1);

/**
 * php tests/verify_analytics_export.php
 * Offline checks for the server-side analytics exports: CSV safety, genuine OOXML workbook structure,
 * validation/authorization gates, download headers and UI/route wiring. Uses in-memory SQLite only.
 */
define('BASE_PATH', dirname(__DIR__));
ini_set('error_log', sys_get_temp_dir() . '/itams-verify-analytics-export.log');
require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/autoload.php';

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Exceptions\ForbiddenException;
use Itams\Exceptions\ValidationException;
use Itams\Http\Response;
use Itams\Repositories\AnalyticsRepository;
use Itams\Services\Analytics\AnalyticsExportService;
use Itams\Services\Analytics\AnalyticsService;
use Itams\Services\Analytics\Export\AnalyticsCsvWriter;
use Itams\Services\Analytics\Export\AnalyticsXlsxWriter;
use Itams\Services\Analytics\Export\ExportCell;

$fail = 0;
$skip = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) {
        $fail++;
    }
};

final class ExportTestAuthorizer implements AuthorizerInterface
{
    /** @var list<string> */
    public array $calls = [];
    public bool $allow = true;

    public function isAuthenticated(): bool { return true; }
    public function can(string $capability): bool { return $this->allow; }
    public function authorize(string $capability): void
    {
        $this->calls[] = $capability;
        if (!$this->allow) {
            throw new ForbiddenException();
        }
    }
    public function userId(): string { return 'emp-1'; }
    public function userName(): string { return 'Tester'; }
    public function roleId(): string { return 'role-1'; }
    public function roleLabel(): string { return 'Administrator'; }
    public function portalPrefix(): string { return 'admin'; }
}

final class ExportTestAudit implements AuditLoggerInterface
{
    /** @var list<array<string,mixed>> */
    public array $entries = [];

    public function record(string $action, string $module, string $record, ?array $before = null, ?array $after = null, string $reason = ''): void
    {
        $this->entries[] = compact('action', 'module', 'record', 'before', 'after', 'reason');
    }
}

final class ExportTestClock implements ClockInterface
{
    public function now(): DateTimeImmutable
    {
        return new DateTimeImmutable('2026-12-25 08:30:00', new DateTimeZone('UTC'));
    }
    public function today(): string { return '2026-12-25'; }
}

/* ---------------------------------------------------------------- ExportCell */
$check(ExportCell::looksLikeFormula('=SUM(A1:A2)'), 'formula: leading = detected');
$check(ExportCell::looksLikeFormula('+1+1'), 'formula: leading + detected');
$check(ExportCell::looksLikeFormula('@SUM(A1)'), 'formula: leading @ detected');
$check(ExportCell::looksLikeFormula("\t=1"), 'formula: leading tab detected');
$check(ExportCell::looksLikeFormula('-1+1'), 'formula: non-numeric minus expression detected');
$check(!ExportCell::looksLikeFormula('-12.50'), 'formula: negative decimal preserved as a number');
$check(!ExportCell::looksLikeFormula('-42'), 'formula: negative integer preserved as a number');
$check(!ExportCell::looksLikeFormula('12.5'), 'formula: plain number not a formula');
$check(!ExportCell::looksLikeFormula(''), 'formula: empty string not a formula');
$check(ExportCell::csvText('=1+1') === "'=1+1", 'csvText: neutralises formulas with an apostrophe');
$check(ExportCell::csvText('-12.50') === '-12.50', 'csvText: leaves negative numbers untouched');
$check(ExportCell::excelDate('2026-12-25', 'date') === 46381.0, 'excelDate: 2026-12-25 -> 46381');
$check(ExportCell::excelDate('2026-12-25 08:30:00', 'datetime') === 46381.354166666664
    || abs((float) ExportCell::excelDate('2026-12-25 08:30:00', 'datetime') - (46381 + 8.5 / 24)) < 1e-9, 'excelDate: datetime keeps time fraction');
$check(ExportCell::excelDate('not-a-date', 'date') === null, 'excelDate: invalid date is null');
$check(ExportCell::excelDate('', 'date') === null, 'excelDate: empty date is null');

/* ---------------------------------------------------------------- CSV writer */
$columns = [
    ['key' => 'product', 'label' => 'Product', 'type' => 'text'],
    ['key' => 'qty', 'label' => 'Qty', 'type' => 'int'],
    ['key' => 'avg', 'label' => 'Avg Daily', 'type' => 'number'],
    ['key' => 'cost', 'label' => 'Cost (PHP)', 'type' => 'currency'],
    ['key' => 'pct', 'label' => 'Change', 'type' => 'percent'],
    ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
    ['key' => 'notes', 'label' => 'Notes', 'type' => 'text'],
];
$rows = [
    [
        'product' => '=HYPERLINK("http://evil.example","x")',
        'qty' => 25,
        'avg' => -12.5,
        'cost' => 1234.5,
        'pct' => 0.0525,
        'date' => '2026-12-25',
        'notes' => "+cmd|' /C calc'!A0",
    ],
    [
        'product' => 'Widget, "Pro"',
        'qty' => -3,
        'avg' => 0,
        'cost' => 0,
        'pct' => 0,
        'date' => '2026-01-02',
        'notes' => "line1\nline2",
    ],
    [
        'product' => '@SUM(A1:A2)',
        'qty' => '=1+1',
        'avg' => '-42',
        'cost' => '-1500.25',
        'pct' => '-0.125',
        'date' => '',
        'notes' => "\t=cmd",
    ],
];
$sheet = ['name' => 'CSV Sheet', 'columns' => $columns, 'rows' => $rows];

$csvStream = fopen('php://temp', 'w+b');
(new AnalyticsCsvWriter())->write($csvStream, $sheet);
rewind($csvStream);
$bom = fread($csvStream, 3);
$check($bom === "\xEF\xBB\xBF", 'csv: starts with UTF-8 BOM');
$parsed = [];
while (($row = fgetcsv($csvStream, 0, ',', '"', '')) !== false) {
    $parsed[] = $row;
}
fclose($csvStream);
$check(count($parsed) === 4, 'csv: header + 3 data rows (quoted newlines stay in one record)');
$check($parsed[0] === ['Product', 'Qty', 'Avg Daily', 'Cost (PHP)', 'Change', 'Date', 'Notes'], 'csv: header labels written');
$check(($parsed[1][0] ?? null) === "'=HYPERLINK(\"http://evil.example\",\"x\")", 'csv: formula text neutralised in first data row');
$check(($parsed[1][1] ?? null) === '25' && ($parsed[1][2] ?? null) === '-12.5', 'csv: positive int and negative number kept numeric');
$check(($parsed[1][3] ?? null) === '1234.5' && ($parsed[1][4] ?? null) === '5.25', 'csv: currency and percent formatted as numbers');
$check(($parsed[1][5] ?? null) === '2026-12-25', 'csv: date stays ISO text');
$check(($parsed[1][6] ?? null) === "'+cmd|' /C calc'!A0", 'csv: leading plus neutralised');
$check(($parsed[2][0] ?? null) === 'Widget, "Pro"', 'csv: commas and quotes round-trip');
$check(($parsed[2][1] ?? null) === '-3' && ($parsed[2][2] ?? null) === '0' && ($parsed[2][4] ?? null) === '0', 'csv: negative int preserved, zeros stable');
$check(($parsed[2][6] ?? null) === "line1\nline2", 'csv: embedded newline preserved inside quoted cell');
$check(($parsed[3][0] ?? null) === "'@SUM(A1:A2)", 'csv: leading @ neutralised');
$check(($parsed[3][1] ?? null) === "'=1+1", 'csv: formula-like text in a numeric column neutralised');
$check(($parsed[3][2] ?? null) === '-42' && ($parsed[3][3] ?? null) === '-1500.25' && ($parsed[3][4] ?? null) === '-12.5', 'csv: numeric strings remain numeric including negatives');
$check(($parsed[3][5] ?? null) === '', 'csv: empty date cell blank');
$check(($parsed[3][6] ?? null) === "'\t=cmd", 'csv: leading tab neutralised');

/* ---------------------------------------------------------------- XLSX writer */
if (!class_exists(ZipArchive::class)) {
    $skip++;
    echo "SKIP xlsx checks: ZipArchive extension is not available\n";
} else {
    $longName = str_repeat('Very Long Analytics Worksheet Name ', 2);
    $xlsxSheet1 = $sheet;
    $xlsxSheet1['name'] = 'Sales/Report:2026 [Q1]';
    $xlsxSheet2 = ['name' => 'Sales/Report:2026 [Q1]', 'columns' => $columns, 'rows' => [$rows[1]]];
    $xlsxSheet3 = ['name' => $longName, 'columns' => $columns, 'rows' => []];
    $xlsxPath = (new AnalyticsXlsxWriter())->write([$xlsxSheet1, $xlsxSheet2, $xlsxSheet3]);
    $check(is_file($xlsxPath), 'xlsx: writer returns a temporary file');
    $realTmp = realpath(dirname($xlsxPath));
    $realPublic = realpath(BASE_PATH . '/public');
    $check($realTmp !== false && $realPublic !== false && !str_starts_with($realTmp, $realPublic), 'xlsx: temporary workbook is outside the public directory');

    $zip = new ZipArchive();
    $opened = $zip->open($xlsxPath);
    $check($opened === true, 'xlsx: file is a readable ZIP archive');
    $entries = [];
    if ($opened === true) {
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $entries[] = (string) $zip->getNameIndex($i);
        }
    }
    $required = [
        '[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
        'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml',
        'docProps/core.xml', 'docProps/app.xml',
    ];
    $missing = array_values(array_diff($required, $entries));
    $check($missing === [], 'xlsx: all required OOXML parts present' . ($missing ? ' (missing: ' . implode(', ', $missing) . ')' : ''));

    $read = static fn (string $name): string => ($opened === true ? (string) $zip->getFromName($name) : '');
    $parseXml = static function (string $xml, string $label) use ($check): ?DOMDocument {
        if ($xml === '') {
            $check(false, "xlsx: $label is empty");
            return null;
        }
        $doc = new DOMDocument();
        $prev = libxml_use_internal_errors(true);
        $ok = $doc->loadXML($xml, LIBXML_NONET);
        $errors = libxml_get_errors();
        libxml_clear_errors();
        libxml_use_internal_errors($prev);
        $check($ok && $errors === [], "xlsx: $label is well-formed XML");
        return $ok ? $doc : null;
    };

    foreach (['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml', 'docProps/core.xml', 'docProps/app.xml'] as $part) {
        $parseXml($read($part), $part);
    }
    $check(!str_contains($read('xl/worksheets/sheet1.xml'), '<f>') && !str_contains($read('xl/worksheets/sheet1.xml'), '<f '), 'xlsx: worksheet contains no formula elements');

    $workbook = $parseXml($read('xl/workbook.xml'), 'workbook.xml (names)');
    if ($workbook) {
        $xp = new DOMXPath($workbook);
        $xp->registerNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
        $sheetNodes = $xp->query('//m:sheets/m:sheet');
        $names = [];
        if ($sheetNodes !== false) {
            foreach ($sheetNodes as $node) {
                if ($node instanceof DOMElement) {
                    $names[] = $node->getAttribute('name');
                }
            }
        }
        $check(count($names) === 3, 'xlsx: workbook declares three worksheets');
        $uniqueLower = array_map('strtolower', $names);
        $check(count(array_unique($uniqueLower)) === 3, 'xlsx: worksheet names are unique (duplicates suffixed)');
        $allValid = true;
        foreach ($names as $name) {
            if ($name === '' || mb_strlen($name) > 31 || preg_match('/[\[\]:*?\/\\\\]/', $name) === 1) {
                $allValid = false;
            }
        }
        $check($allValid, 'xlsx: sheet names respect Excel rules (<=31 chars, no []:*?/\\ )');
        $check(($names[0] ?? '') === 'Sales Report 2026 Q1', 'xlsx: invalid sheet-name characters replaced');
        $check(str_ends_with((string) ($names[1] ?? ''), ' (2)'), 'xlsx: duplicate sheet name receives numeric suffix');
    }

    $ct = $read('[Content_Types].xml');
    $check(substr_count($ct, 'spreadsheetml.worksheet+xml') === 3, 'xlsx: content types override each worksheet');
    $check(str_contains($ct, 'spreadsheetml.styles+xml') && str_contains($ct, 'spreadsheetml.sheet.main+xml'), 'xlsx: content types declare workbook and styles');
    $check(str_contains($read('docProps/app.xml'), '<vt:vector size="3" baseType="lpstr">'), 'xlsx: app properties list all sheet titles');

    $sheetXml = $read('xl/worksheets/sheet1.xml');
    $check(str_contains($sheetXml, '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'), 'xlsx: header row frozen');
    $check(str_contains($sheetXml, '<autoFilter ref="A1:G1"/>'), 'xlsx: auto-filter spans header row');
    $check(substr_count($sheetXml, '<col ') === 7, 'xlsx: column widths written for every column');
    $check(preg_match('/<col min="1" max="1" width="[0-9.]+" customWidth="1"\/>/', $sheetXml) === 1, 'xlsx: column width entries include customWidth');

    $sheetDoc = $parseXml($sheetXml, 'sheet1 (cells)');
    if ($sheetDoc) {
        $xp = new DOMXPath($sheetDoc);
        $xp->registerNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
        $cell = static function (string $ref) use ($xp): ?DOMElement {
            $nodes = $xp->query('//m:c[@r="' . $ref . '"]');
            if ($nodes === false || $nodes->length === 0) {
                return null;
            }
            $node = $nodes->item(0);
            return $node instanceof DOMElement ? $node : null;
        };
        $textOf = static function (?DOMElement $node): string {
            if (!$node) {
                return '';
            }
            return (string) $node->textContent;
        };

        $a1 = $cell('A1');
        $check($a1 !== null && $a1->getAttribute('t') === 'inlineStr' && $a1->getAttribute('s') === '1' && $a1->textContent === 'Product', 'xlsx: header cell is a styled inline string');
        $a2 = $cell('A2');
        $check($a2 !== null && $a2->getAttribute('t') === 'inlineStr' && $a2->textContent === '=HYPERLINK("http://evil.example","x")', 'xlsx: formula-like text stored as explicit inline string');
        $b2 = $cell('B2');
        $check($b2 !== null && $b2->getAttribute('s') === '2' && $textOf($b2) === '25', 'xlsx: integer cell stored numerically with int style');
        $c2 = $cell('C2');
        $check($c2 !== null && $c2->getAttribute('s') === '3' && $textOf($c2) === '-12.5', 'xlsx: negative number stored numerically with decimal style');
        $d2 = $cell('D2');
        $check($d2 !== null && $d2->getAttribute('s') === '4' && $textOf($d2) === '1234.5', 'xlsx: currency cell stored numerically with PHP currency style');
        $e2 = $cell('E2');
        $check($e2 !== null && $e2->getAttribute('s') === '5' && $textOf($e2) === '0.0525', 'xlsx: percentage stored as a fraction with percent style');
        $f2 = $cell('F2');
        $check($f2 !== null && $f2->getAttribute('s') === '6' && $textOf($f2) === '46381', 'xlsx: date stored as Excel serial with date style');

        $b4 = $cell('B4');
        $check($b4 !== null && $b4->getAttribute('t') === 'inlineStr' && $b4->textContent === '=1+1', 'xlsx: formula-like text in numeric column stays text (no formula)');
        $c4 = $cell('C4');
        $check($c4 !== null && $c4->getAttribute('s') === '3' && $textOf($c4) === '-42', 'xlsx: negative numeric string kept numeric');
        $d4 = $cell('D4');
        $check($d4 !== null && $d4->getAttribute('s') === '4' && $textOf($d4) === '-1500.25', 'xlsx: negative currency kept numeric');
        $e4 = $cell('E4');
        $check($e4 !== null && $e4->getAttribute('s') === '5' && $textOf($e4) === '-0.125', 'xlsx: negative percentage kept numeric');
        $f4 = $cell('F4');
        $check($f4 === null, 'xlsx: empty date cell omitted');
        $check($cell('A3') !== null && $textOf($cell('A3')) === 'Widget, "Pro"', 'xlsx: quotes and commas survive in inline strings');
        $g3 = $cell('G3');
        $check($g3 !== null && $g3->textContent === "line1\nline2", 'xlsx: embedded newline survives in inline string');
    }

    $styles = $read('xl/styles.xml');
    $check(str_contains($styles, '<b/>'), 'xlsx: bold font defined for header');
    $check(str_contains($styles, 'formatCode="&quot;PHP&quot; #,##0.00"'), 'xlsx: PHP currency number format defined');
    $check(str_contains($styles, '<numFmt numFmtId="167" formatCode="0.0%"/>'), 'xlsx: percentage number format defined');
    $check(str_contains($styles, 'formatCode="yyyy-mm-dd"') && str_contains($styles, 'formatCode="yyyy-mm-dd hh:mm:ss"'), 'xlsx: date and datetime formats defined');
    $check(str_contains($styles, '<cellXfs count="9">'), 'xlsx: cell style table matches referenced style ids');

    $rels = $read('xl/_rels/workbook.xml.rels');
    $relTargets = [];
    if (preg_match_all('/Target="([^"]+)"/', $rels, $m) === 1 || !empty($m[1])) {
        $relTargets = $m[1];
    }
    $targetsExist = true;
    foreach ($relTargets as $target) {
        if (!in_array('xl/' . ltrim($target, '/'), $entries, true)) {
            $targetsExist = false;
        }
    }
    $check($targetsExist && count($relTargets) === 4, 'xlsx: workbook relationships point to existing parts (3 sheets + styles)');

    if ($opened === true) {
        $zip->close();
    }
    @unlink($xlsxPath);
    $check(!is_file($xlsxPath), 'xlsx: temporary workbook removed');
}

/* ---------------------------------------------------------------- Export service gates */
$pdo = new PDO('sqlite::memory:');
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->exec('CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT, is_active INTEGER)');
$pdo->exec("INSERT INTO categories VALUES (1, 'Laptops', 1)");
$pdo->exec('CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, tracking TEXT, unit TEXT, min_stock REAL, unit_cost REAL, category_id INTEGER, is_active INTEGER)');
$pdo->exec("INSERT INTO products VALUES (10, 'Dell Latitude', 'quantity', 'unit', 2, 50000, 1, 1)");
$pdo->exec('CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT, is_active INTEGER)');
$pdo->exec("INSERT INTO departments VALUES (1, 'IT', 1)");

$auth = new ExportTestAuthorizer();
$audit = new ExportTestAudit();
$clock = new ExportTestClock();
$exportService = new AnalyticsExportService(
    new AnalyticsService(new AnalyticsRepository($pdo), $auth),
    $auth,
    $audit,
    $clock,
    new AnalyticsCsvWriter(),
    new AnalyticsXlsxWriter(),
);

$validationFields = static function (array $input) use ($exportService): array {
    try {
        $exportService->export($input);
        return ['__no_exception__' => 'true'];
    } catch (ValidationException $e) {
        return $e->fields();
    }
};

$fields = $validationFields(['dataset' => 'bogus', 'format' => 'pdf']);
$check(isset($fields['dataset'], $fields['format']), 'service: unsupported dataset and format are rejected with field errors');
$check($auth->calls === ['reports.operational'], 'service: export requires reports.operational capability');
$check($audit->entries === [], 'service: validation failures do not write audit entries');

$fields = $validationFields(['dataset' => 'overview', 'format' => 'csv', 'start' => '2026-02-30', 'end' => '2026-13-01', 'horizon' => '45', 'product_id' => '999']);
$check(isset($fields['start'], $fields['end'], $fields['horizon'], $fields['product_id']), 'service: invalid dates, horizon and unknown product are rejected');
$check(str_contains($fields['product_id'] ?? '', 'valid active product'), 'service: unknown product message is explicit');

$fields = $validationFields(['dataset' => 'overview', 'format' => 'csv', 'start' => '2026-05-02', 'end' => '2026-05-01']);
$check(isset($fields['end']) && !isset($fields['start']), 'service: start after end rejected on end date');

$fields = $validationFields(['dataset' => 'overview', 'format' => 'csv', 'start' => 'bad-date', 'horizon' => '30', 'product_id' => '10']);
$check(isset($fields['start']) && !isset($fields['product_id']) && !isset($fields['horizon']) && !isset($fields['dataset']) && !isset($fields['format']), 'service: known product, horizon and dataset pass validation');
$check($audit->entries === [], 'service: no audit entries written before a successful build');

$auth->allow = false;
$denied = false;
try {
    $exportService->export(['dataset' => 'overview', 'format' => 'csv']);
} catch (ForbiddenException) {
    $denied = true;
}
$check($denied, 'service: unauthorized export is denied before validation/build');
$auth->allow = true;

/* ---------------------------------------------------------------- Response::download */
$tmpDownload = tempnam(sys_get_temp_dir(), 'itams-dl-');
file_put_contents($tmpDownload, 'abc');
$cleaned = false;
$streamed = '';
$response = Response::download(
    'bad name/../evil.csv',
    'text/csv; charset=utf-8',
    static function () use ($tmpDownload, &$streamed): void {
        $streamed = (string) file_get_contents($tmpDownload);
        echo $streamed;
    },
    3,
    static function () use (&$cleaned, $tmpDownload): void {
        $cleaned = true;
        @unlink($tmpDownload);
    },
);
$prop = new ReflectionProperty(Response::class, 'headers');
$headers = $prop->getValue($response);
$check(($headers['Content-Type'] ?? '') === 'text/csv; charset=utf-8', 'response: download sets content type');
$check(($headers['Content-Disposition'] ?? '') === 'attachment; filename="evil.csv"', 'response: filename sanitised in Content-Disposition');
$check(($headers['Cache-Control'] ?? '') === 'no-store, private, max-age=0', 'response: downloads are not cached');
$check(($headers['X-Content-Type-Options'] ?? '') === 'nosniff' && ($headers['Content-Length'] ?? '') === '3', 'response: download headers include nosniff and Content-Length');
$streamProp = new ReflectionProperty(Response::class, 'streamer');
ob_start();
($streamProp->getValue($response))();
ob_end_clean();
$check($streamed === 'abc', 'response: streamer writes the generated file');
$check(!$cleaned, 'response: cleanup runs after streaming, not before');
$headersAlreadySent = headers_sent();
ob_start();
$response->send();
$sent = ob_get_clean();
if ($headersAlreadySent) {
    $check($sent === '', 'response: send() after prior output does not leak the file body');
    $check($cleaned && !is_file($tmpDownload), 'response: cleanup runs after send()');
} else {
    $check($sent === 'abc', 'response: send() streams the generated content');
    $check($cleaned && !is_file($tmpDownload), 'response: cleanup runs after send()');
}

/* ---------------------------------------------------------------- Wiring */
$routes = (string) file_get_contents(BASE_PATH . '/routes/api.php');
$check(str_contains($routes, "\$api->add('POST', '/api/analytics/export', AnalyticsController::class, 'export');"), 'wiring: POST export route registered');
$posGroup = strpos($routes, 'VerifyCsrfToken::class], function');
$posExport = strpos($routes, "'/api/analytics/export'");
$posEnd = strrpos($routes, '});');
$check($posGroup !== false && $posExport !== false && $posExport > $posGroup && ($posEnd === false || $posExport < $posEnd), 'wiring: export route sits inside the authenticated + CSRF API group');
$check(method_exists(\Itams\Http\Controllers\AnalyticsController::class, 'export'), 'wiring: controller export action exists');
$check(str_contains((string) file_get_contents(BASE_PATH . '/app/Http/Controllers/AnalyticsController.php'), 'Response::download('), 'wiring: controller streams through Response::download');

$view = (string) file_get_contents(BASE_PATH . '/app/Views/pages/shared/analytics/index.php');
$check(substr_count($view, 'data-export-format="') === 2 && str_contains($view, 'data-export-format="csv"') && str_contains($view, 'data-export-format="xlsx"'), 'ui: export menu offers CSV and Excel');
foreach (['overview', 'inventory', 'demand', 'maintenance', 'reorder', 'insights'] as $tab) {
    $check(str_contains($view, 'data-tab-panel="' . $tab . '"'), "ui: panel host for $tab exists");
}
$layout = (string) file_get_contents(BASE_PATH . '/app/Views/layouts/app.php');
$check(str_contains($layout, "asset('css/analytics.css')"), 'ui: analytics stylesheet linked in layout');

$jsRoot = BASE_PATH . '/public/assets/js/pages/shared/analytics';
foreach (['asset-reports.js', 'analyticsUi.js', 'charts.js', 'panels/overview.js', 'panels/inventory.js', 'panels/demand.js', 'panels/maintenance.js', 'panels/reorder.js', 'panels/insights.js'] as $file) {
    $check(is_file($jsRoot . '/' . $file), "ui: JS module $file exists");
}
$controllerJs = (string) file_get_contents($jsRoot . '/asset-reports.js');
foreach (['panels/overview.js', 'panels/inventory.js', 'panels/demand.js', 'panels/maintenance.js', 'panels/reorder.js', 'panels/insights.js'] as $panel) {
    $check(str_contains($controllerJs, $panel), "ui: controller imports $panel");
}
$serviceJs = (string) file_get_contents(BASE_PATH . '/public/assets/js/services/analyticsService.js');
$check(str_contains($serviceJs, "method: 'POST'") && str_contains($serviceJs, "'X-CSRF-Token'") && str_contains($serviceJs, "'/api/analytics/export'"), 'ui: export client uses CSRF-protected POST');
$sw = (string) file_get_contents(BASE_PATH . '/public/sw.js');
$check(str_contains($sw, "if (request.method !== 'GET') { return; }") && str_contains($sw, "if (!url.pathname.startsWith('/assets/')) { return; }"), 'pwa: service worker ignores non-GET and non-asset requests (exports safe)');

echo PHP_EOL . ($fail === 0 ? 'PASS' : "FAIL ($fail)") . ($skip > 0 ? " (skipped $skip group(s))" : '') . PHP_EOL;
exit($fail === 0 ? 0 : 1);
