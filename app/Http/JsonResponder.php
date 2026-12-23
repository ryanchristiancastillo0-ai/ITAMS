<?php
declare(strict_types=1);

namespace Itams\Http;

use Itams\Exceptions\DomainException;
use Throwable;

/** Builds Responses and turns exceptions into the right status code. Controllers never call header() or echo. */
class JsonResponder
{
    /** @param array<string,mixed>|list<mixed> $data */
    public function ok(array $data, int $status = 200): Response
    {
        return new Response($status, ['data' => $data]);
    }

    public function noContent(): Response
    {
        return new Response(200, ['data' => null]);
    }

    public function fail(Throwable $e): Response
    {
        if ($e instanceof DomainException) {
            return new Response($e->status(), ['error' => $e->getMessage(), 'fields' => (object) $e->fields()]);
        }
        error_log((string) $e); // details go to the server log, never to the browser
        return new Response(500, ['error' => 'Something went wrong. Please try again.']);
    }
}
