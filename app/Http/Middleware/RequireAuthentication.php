<?php
declare(strict_types=1);

namespace Itams\Http\Middleware;

use Itams\Contracts\AuthorizerInterface;
use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;

final class RequireAuthentication implements MiddlewareInterface
{
    public function __construct(private readonly AuthorizerInterface $auth, private readonly JsonResponder $json)
    {
    }

    public function handle(Request $request, callable $next): Response
    {
        if (!$this->auth->isAuthenticated()) {
            return new Response(401, ['error' => 'Please sign in.', 'fields' => (object) []]);
        }
        return $next($request);
    }
}
