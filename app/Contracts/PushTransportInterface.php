<?php
declare(strict_types=1);

namespace Itams\Contracts;

use Itams\Push\PushResult;

/** Swappable Web Push transport. Production uses WebPushTransport (native PHP OpenSSL + cURL); tests use a fake. */
interface PushTransportInterface
{
    /**
     * @param array{endpoint:string,p256dh:string,auth:string,content_encoding:string} $subscription
     * @param array<string,mixed> $payload structured notification payload
     * @param array{ttl?:int,urgency?:string} $options
     */
    public function send(array $subscription, array $payload, array $options = []): PushResult;
}
