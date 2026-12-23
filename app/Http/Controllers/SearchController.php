<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\SearchService;

final class SearchController
{
    public function __construct(private readonly SearchService $search, private readonly JsonResponder $json)
    {
    }

    public function index(Request $r): Response
    {
        $q = trim((string) $r->query('q', ''));
        return $this->json->ok($this->search->search($q));
    }
}
