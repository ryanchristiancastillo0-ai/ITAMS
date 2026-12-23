<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\LocationService;

final class LocationController
{
    public function __construct(private readonly LocationService $service, private readonly JsonResponder $json)
    {
    }

    public function index(Request $r): Response
    {
        return $this->json->ok($this->service->list());
    }

    public function form(Request $r): Response
    {
        return $this->json->ok($this->service->formData());
    }

    public function store(Request $r): Response
    {
        return $this->json->ok(['id' => $this->service->save($r->body)], 201);
    }

    public function update(Request $r): Response
    {
        return $this->json->ok(['id' => $this->service->save($r->body, $r->param('id'))]);
    }

    public function destroy(Request $r): Response
    {
        $this->service->remove($r->param('id'));
        return $this->json->noContent();
    }
}
