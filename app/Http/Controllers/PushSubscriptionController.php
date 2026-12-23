<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\Push\PushSubscriptionService;

/** Thin controller for Web Push: the signed-in person is always the session user. */
final class PushSubscriptionController
{
    public function __construct(
        private readonly PushSubscriptionService $service,
        private readonly JsonResponder $json,
    ) {
    }

    public function publicKey(Request $r): Response
    {
        return $this->json->ok($this->service->publicConfig());
    }

    public function status(Request $r): Response
    {
        $hash = $r->query['endpoint_hash'] ?? null;
        return $this->json->ok($this->service->status(is_string($hash) ? $hash : null));
    }

    public function subscribe(Request $r): Response
    {
        return $this->json->ok($this->service->subscribe($r->body));
    }

    public function unsubscribe(Request $r): Response
    {
        return $this->json->ok($this->service->unsubscribe($r->body));
    }

    public function test(Request $r): Response
    {
        return $this->json->ok($this->service->sendTest($r->body));
    }
}
