<?php
declare(strict_types=1);

namespace Itams\Http\Middleware;

use Itams\Http\Request;
use Itams\Http\Response;

/** State-changing requests must send the session token in the X-CSRF-Token header (the page provides it in #itams-ctx). */
final class VerifyCsrfToken implements MiddlewareInterface
{
    public function __construct(private readonly string $expected)
    {
    }

    public function handle(Request $request, callable $next): Response
    {
        if (!in_array($request->method, ['GET', 'HEAD', 'OPTIONS'], true)) {
            $sent = $request->header('x-csrf-token');
            if ($sent === '' || $this->expected === '' || !hash_equals($this->expected, $sent)) {
                return new Response(419, ['error' => 'Your session expired. Reload the page and try again.', 'fields' => (object) []]);
            }
        }
        return $next($request);
    }
}
