<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\UserService;

/** Thin on purpose: read the request, call the service, shape the response. */
final class UserController
{
    public function __construct(private readonly UserService $service, private readonly JsonResponder $json)
    {
    }

    public function index(Request $r): Response
    {
        return $this->json->ok($this->service->list());
    }

    public function summary(Request $r): Response
    {
        return $this->json->ok($this->service->summary());
    }

    public function form(Request $r): Response
    {
        $role = $r->query['role'] ?? null;
        return $this->json->ok($this->service->formData(is_string($role) ? $role : null));
    }

    public function store(Request $r): Response
    {
        return $this->json->ok(['id' => $this->service->create($r->body)], 201);
    }

    public function update(Request $r): Response
    {
        $id = $r->param('id');
        $this->service->update($id, $r->body);
        return $this->json->ok(['id' => $id]);
    }

    public function setRole(Request $r): Response
    {
        $this->service->setRole($r->param('id'), (string) $r->input('role', ''));
        return $this->json->noContent();
    }

    public function setActive(Request $r): Response
    {
        $this->service->setActive($r->param('id'), (bool) $r->input('active', false));
        return $this->json->noContent();
    }
}
