<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\IncidentService;

final class IncidentController
{
    public function __construct(private readonly IncidentService $service, private readonly JsonResponder $json)
    {
    }

    public function index(Request $r): Response
    {
        return $this->json->ok($this->service->list());
    }

    public function facets(Request $r): Response
    {
        return $this->json->ok($this->service->facets());
    }

    public function summary(Request $r): Response
    {
        return $this->json->ok($this->service->summary());
    }

    public function form(Request $r): Response
    {
        return $this->json->ok($this->service->formData());
    }

    public function show(Request $r): Response
    {
        $row = $this->service->get($r->param('id'));
        if (!$row) {
            return $this->json->error('Incident not found.', 404);
        }
        return $this->json->ok($row);
    }

    public function store(Request $r): Response
    {
        return $this->json->ok(['id' => $this->service->create($r->body)], 201);
    }

    public function start(Request $r): Response
    {
        $this->service->start($r->param('id'), (string) $r->input('techId', ''));
        return $this->json->noContent();
    }

    public function resolve(Request $r): Response
    {
        $this->service->resolve($r->param('id'), (string) $r->input('resolution', $r->input('note', '')));
        return $this->json->noContent();
    }

    public function close(Request $r): Response
    {
        $this->service->close($r->param('id'), (string) $r->input('note', ''));
        return $this->json->noContent();
    }

    public function declareLost(Request $r): Response
    {
        $this->service->declareLost($r->param('id'), (string) $r->input('note', ''));
        return $this->json->noContent();
    }
}
