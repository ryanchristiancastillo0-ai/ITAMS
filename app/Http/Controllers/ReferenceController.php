<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\ReferenceService;

final class ReferenceController
{
    public function __construct(private readonly ReferenceService $service, private readonly JsonResponder $json)
    {
    }

    public function index(Request $r): Response
    {
        return $this->json->ok($this->service->snapshot());
    }
}
