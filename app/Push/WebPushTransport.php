<?php
declare(strict_types=1);

namespace Itams\Push;

use Closure;
use ErrorException;
use Itams\Contracts\PushTransportInterface;
use Itams\Exceptions\Push\PushConfigurationException;
use Itams\Support\OpenSslConfig;
use JsonException;
use Throwable;

/**
 * Pure vanilla PHP Web Push delivery: VAPID JWT (RFC 8292) + aes128gcm encryption (RFC 8291 / RFC 8188)
 * using native OpenSSL/hash functions, and native cURL for the HTTP request. No Composer packages.
 * Endpoints are allowlisted push providers over HTTPS; redirects are never followed; TLS verification is always on.
 */
final class WebPushTransport implements PushTransportInterface
{
    private const RECORD_SIZE = 4096;
    /** @var ?Closure(string, array<int,string>, string): array{status:int,body:string,errno:int,error:string,headers?:array<string,string>} */
    private readonly ?Closure $http;

    /**
     * @param ?callable $http test seam: receives (endpoint, headers, body) and returns the response array.
     *                        Production leaves it null and uses native cURL.
     */
    public function __construct(private readonly PushSettings $settings, ?callable $http = null)
    {
        $this->http = $http !== null ? Closure::fromCallable($http) : null;
    }

    /** @param array{endpoint:string,p256dh:string,auth:string,content_encoding:string} $subscription */
    public function send(array $subscription, array $payload, array $options = []): PushResult
    {
        OpenSslConfig::ensure();
        try {
            $this->settings->assertReady();
        } catch (PushConfigurationException $e) {
            return PushResult::permanent(null, 'config_invalid', $e->getMessage());
        }
        $endpoint = (string) ($subscription['endpoint'] ?? '');
        if (!self::safeEndpoint($endpoint)) {
            return PushResult::permanent(null, 'invalid_endpoint', 'The push subscription endpoint is not allowed.');
        }
        $encoding = (string) ($subscription['content_encoding'] ?? 'aes128gcm');
        if ($encoding !== 'aes128gcm') {
            return PushResult::permanent(null, 'unsupported_content_encoding', 'Only aes128gcm Web Push subscriptions are supported.');
        }
        $p256dh = (string) ($subscription['p256dh'] ?? '');
        $authSecret = (string) ($subscription['auth'] ?? '');
        if (!WebPushCrypto::isValidPublicKey($p256dh) || !WebPushCrypto::isValidAuthSecret($authSecret)) {
            return PushResult::permanent(null, 'invalid_subscription', 'The push subscription keys are not valid.');
        }
        try {
            $json = json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        } catch (JsonException) {
            return PushResult::permanent(null, 'payload_encode_failed', 'The push payload could not be encoded.');
        }
        // aes128gcm single record: ciphertext + 16-byte tag + 1-byte delimiter must fit the 4096-byte record size.
        if (strlen($json) > self::RECORD_SIZE - 17) {
            return PushResult::permanent(null, 'payload_too_large', 'The push payload is too large.');
        }
        $ttl = max(0, (int) ($options['ttl'] ?? $this->settings->ttlSeconds));
        $urgency = (string) ($options['urgency'] ?? 'normal');
        if (!in_array($urgency, ['very-low', 'low', 'normal', 'high'], true)) {
            $urgency = 'normal';
        }

        try {
            $body = WebPushCrypto::encryptAes128Gcm($json, $p256dh, $authSecret);
            $authorization = WebPushCrypto::vapidAuthorization($endpoint, $this->settings->subject, $this->settings->publicKey, $this->settings->privateKey);
        } catch (ErrorException) {
            return PushResult::permanent(null, 'invalid_subscription_or_payload', 'The push subscription or payload could not be encrypted.');
        } catch (Throwable) {
            return PushResult::permanent(null, 'crypto_failed', 'The push message could not be prepared.');
        }

        $headers = [
            'Content-Type: application/octet-stream',
            'Content-Encoding: aes128gcm',
            'TTL: ' . $ttl,
            'Urgency: ' . $urgency,
            'Content-Length: ' . strlen($body),
            'Authorization: ' . $authorization,
        ];

        try {
            $response = $this->http !== null
                ? ($this->http)($endpoint, $headers, $body)
                : self::curlPost($endpoint, $headers, $body, $this->settings->timeoutSeconds);
        } catch (Throwable) {
            return PushResult::uncertain(null, 'transport_error', 'The push service request failed without a reliable result; it will not be retried automatically.');
        }

        return $this->classify($response);
    }

    /**
     * @param array<int,string> $headers
     * @return array{status:int,body:string,errno:int,error:string,headers:array<string,string>}
     */
    private static function curlPost(string $endpoint, array $headers, string $body, int $timeout): array
    {
        $ch = curl_init($endpoint);
        $responseHeaders = [];
        $options = [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_CONNECTTIMEOUT => min(5, max(1, $timeout)),
            CURLOPT_TIMEOUT => max(1, $timeout),
            CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$responseHeaders): int {
                $parts = explode(':', $line, 2);
                if (count($parts) === 2) {
                    $responseHeaders[strtolower(trim($parts[0]))] = trim($parts[1]);
                }
                return strlen($line);
            },
        ];
        if (defined('CURLOPT_PROTOCOLS')) {
            $options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTPS;
        }
        curl_setopt_array($ch, $options);
        $responseBody = curl_exec($ch);
        $errno = curl_errno($ch);
        $error = $errno !== 0 ? curl_error($ch) : '';
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return ['status' => $status, 'body' => is_string($responseBody) ? $responseBody : '', 'errno' => $errno, 'error' => $error, 'headers' => $responseHeaders];
    }

    /** @param array<string,mixed> $res */
    private function classify(array $res): PushResult
    {
        $errno = (int) ($res['errno'] ?? 0);
        if ($errno !== 0) {
            if ($errno === CURLE_OPERATION_TIMEDOUT) {
                return PushResult::uncertain(null, 'request_timeout', 'The push request timed out after it may have been sent; it will not be resent automatically.');
            }
            if (in_array($errno, [CURLE_SEND_ERROR, CURLE_RECV_ERROR, CURLE_PARTIAL_FILE, CURLE_GOT_NOTHING], true)) {
                return PushResult::uncertain(null, 'transport_interrupted', 'The push connection ended after the request may have been sent; it will not be resent automatically.');
            }
            if (in_array($errno, [CURLE_COULDNT_CONNECT, CURLE_COULDNT_RESOLVE_HOST, CURLE_COULDNT_RESOLVE_PROXY], true)) {
                return PushResult::retryable(null, 'connection_failed', 'Could not connect to the push service.');
            }
            if (in_array($errno, [CURLE_SSL_CONNECT_ERROR, CURLE_SSL_CERTPROBLEM, CURLE_SSL_CACERT, CURLE_SSL_PEER_CERTIFICATE], true)) {
                return PushResult::permanent(null, 'tls_error', 'The secure connection to the push service failed.');
            }
            return PushResult::uncertain(null, 'transport_error', 'The push request failed without a reliable result; it will not be retried automatically.');
        }
        $status = (int) ($res['status'] ?? 0);
        $headers = is_array($res['headers'] ?? null) ? $res['headers'] : [];
        $retryAfter = self::retryAfter($headers);
        return match (true) {
            $status >= 200 && $status < 300 => PushResult::accepted($status),
            $status === 400 => PushResult::permanent($status, 'bad_request', 'The push service rejected the request.'),
            $status === 401, $status === 403 => PushResult::permanent($status, 'auth_failed', 'The push service rejected the VAPID credentials.'),
            $status === 404, $status === 410 => PushResult::permanent($status, 'subscription_expired', 'The push subscription has expired or was revoked.', true),
            $status === 413 => PushResult::permanent($status, 'payload_too_large', 'The push payload was too large for the push service.'),
            $status === 422 => PushResult::permanent($status, 'unprocessable', 'The push service could not process the notification.'),
            $status === 429 => PushResult::retryable($status, 'rate_limited', 'The push service rate limit was reached.', $retryAfter > 0 ? $retryAfter : 30),
            $status >= 500 => PushResult::retryable($status, 'provider_error', 'The push service is temporarily unavailable (HTTP ' . $status . ').', $retryAfter),
            $status >= 300 && $status < 400 => PushResult::permanent($status, 'unexpected_redirect', 'The push service returned an unexpected redirect.'),
            $status > 0 => PushResult::permanent($status, 'http_error', 'The push service rejected the request (HTTP ' . $status . ').'),
            default => PushResult::uncertain($status, 'no_response', 'The push service did not return a response; it will not be retried automatically.'),
        };
    }

    /** @param array<string,mixed> $headers */
    private static function retryAfter(array $headers): int
    {
        $raw = '';
        foreach ($headers as $name => $value) {
            if (strtolower((string) $name) === 'retry-after' && is_string($value)) {
                $raw = trim($value);
                break;
            }
        }
        if ($raw === '') {
            return 0;
        }
        $seconds = ctype_digit($raw) ? (int) $raw : max(0, (int) strtotime($raw) - time());
        return max(0, min(900, $seconds));
    }

    /** Mirrors the provider allowlist used when subscriptions are registered (defence in depth before encrypting/sending). */
    public static function safeEndpoint(string $endpoint): bool
    {
        if ($endpoint === '' || strlen($endpoint) > 2048 || preg_match('/[\x00-\x20\x7F]/', $endpoint) === 1) {
            return false;
        }
        $parts = parse_url($endpoint);
        if (!is_array($parts) || strtolower((string) ($parts['scheme'] ?? '')) !== 'https') {
            return false;
        }
        if (isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])) {
            return false;
        }
        return self::allowedHost(strtolower((string) ($parts['host'] ?? '')));
    }

    public static function allowedHost(string $host): bool
    {
        if ($host === '') {
            return false;
        }
        // Chrome/Chromium (FCM endpoints, including regional jmtN.google.com hosts), Firefox, Edge/WNS, Safari.
        if (in_array($host, ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'push.services.mozilla.com'], true)) {
            return true;
        }
        if (preg_match('/^jmt[0-9]{1,3}\.google\.com$/', $host) === 1) {
            return true;
        }
        return str_ends_with($host, '.notify.windows.com') || str_ends_with($host, '.push.apple.com') || str_ends_with($host, '.push.services.mozilla.com');
    }
}
