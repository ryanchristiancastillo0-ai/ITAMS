<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\Analytics\AnalyticsExportService;
use Itams\Services\Analytics\AnalyticsService;

final class AnalyticsController
{
    public function __construct(
        private readonly AnalyticsService $service,
        private readonly JsonResponder $json,
        private readonly AnalyticsExportService $exporter,
    ) {
    }

    public function options(Request $r): Response
    {
        return $this->json->ok($this->service->options());
    }

    public function overview(Request $r): Response
    {
        return $this->json->ok($this->service->overview($r->query));
    }

    public function inventory(Request $r): Response
    {
        return $this->json->ok($this->service->inventory($r->query));
    }

    public function demand(Request $r): Response
    {
        return $this->json->ok($this->service->demand($r->query));
    }

    public function maintenance(Request $r): Response
    {
        return $this->json->ok($this->service->maintenance($r->query));
    }

    public function reorder(Request $r): Response
    {
        return $this->json->ok($this->service->reorderRows($r->query));
    }

    public function insights(Request $r): Response
    {
        return $this->json->ok($this->service->insights($r->query));
    }

    public function financial(Request $r): Response
    {
        return $this->json->ok($this->service->financial($r->query));
    }

    /** POST /api/analytics/export — authenticated, CSRF-protected, server-recalculated CSV/XLSX download. */
    public function export(Request $r): Response
    {
        $file = $this->exporter->export($r->body);
        return Response::download(
            (string) $file['filename'],
            (string) $file['contentType'],
            $file['stream'],
            $file['size'] ?? null,
            $file['cleanup'] ?? null,
        );
    }
}