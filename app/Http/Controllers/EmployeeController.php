<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\EmployeeService;

final class EmployeeController
{
    public function __construct(private readonly EmployeeService $service, private readonly JsonResponder $json)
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
        return $this->json->ok($this->service->get($r->param('id')));
    }

    public function store(Request $r): Response
    {
        return $this->json->ok(['id' => $this->service->save($r->body)], 201);
    }

    public function update(Request $r): Response
    {
        return $this->json->ok(['id' => $this->service->save($r->body, $r->param('id'))]);
    }

    public function setActive(Request $r): Response
    {
        $this->service->setActive($r->param('id'), (bool) $r->input('active', false));
        return $this->json->noContent();
    }
}
