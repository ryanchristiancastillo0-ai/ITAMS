<?php
declare(strict_types=1);

namespace Itams\Http\Middleware;

use Itams\Http\Request;
use Itams\Http\Response;

interface MiddlewareInterface
{
    /** @param callable(Request):Response $next */
    public function handle(Request $request, callable $next): Response;
}
