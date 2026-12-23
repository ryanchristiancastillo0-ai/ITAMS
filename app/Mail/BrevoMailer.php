<?php
declare(strict_types=1);

namespace Itams\Mail;

use Itams\Contracts\MailTransportInterface;
use Itams\Exceptions\Mail\MailConfigurationException;
use JsonException;

/**
 * Brevo transactional email through the REST API (native cURL, no SDK).
 * Fixed trusted endpoint; TLS verification is always on; credentials come only from server-side configuration.
 */
final class BrevoMailer implements MailTransportInterface
{
    private const ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

    /** @var ?callable(string, array<int,string>): array{status:int,body:string,errno:int,error:string,headers?:array<string,string>} */
    private $http;

    /**
     * @param ?callable $http test seam only: receives the JSON body + headers, returns a response array.
     *                        Production leaves it null and uses native cURL.
     */
    public function __construct(private readonly MailSettings $settings, ?callable $http = null)
    {
        $this->http = $http;
    }

    public function send(EmailMessage $message, string $deliveryMode): DeliveryResult
    {
        try {
            $this->settings->assertReadyToSend($deliveryMode);
        } catch (MailConfigurationException $e) {
            return DeliveryResult::permanent('config_invalid', $e->getMessage());
        }

        $toEmail = trim($message->toEmail);
        if (!filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
            return DeliveryResult::permanent('invalid_recipient', 'The recipient email address is not valid.');
        }
        $toName = str_replace(["\r", "\n"], ' ', trim($message->toName));
        $subject = trim($message->subject);
        if ($subject === '' || mb_strlen($subject) > 255 || preg_match('/[\r\n]/', $subject) === 1) {
            return DeliveryResult::permanent('invalid_subject', 'The email subject is missing or not valid.');
        }

        // Development never delivers to database recipients: replace the recipient and mark the subject.
        if ($deliveryMode === 'development') {
            $toEmail = $this->settings->testRecipient;
            $toName = 'Test Recipient';
            $subject = '[DEV] ' . $subject;
        }

        $payload = [
            'sender' => ['name' => $this->settings->fromName, 'email' => $this->settings->fromAddress],
            'to' => [['email' => $toEmail, 'name' => $toName !== '' ? mb_substr($toName, 0, 120) : $toEmail]],
            'subject' => $subject,
            'htmlContent' => $message->html,
        ];
        if ($deliveryMode === 'sandbox') {
            // Brevo validates the call without delivering it.
            $payload['headers'] = ['X-Sib-Sandbox' => 'drop'];
        }

        try {
            $json = json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        } catch (JsonException $e) {
            return DeliveryResult::permanent('payload_encode_failed', 'The email payload could not be encoded.');
        }

        $headers = [
            'accept: application/json',
            'content-type: application/json',
            'api-key: ' . $this->settings->apiKey,
        ];
        $response = $this->http !== null ? ($this->http)($json, $headers) : $this->curlPost($json, $headers);

        return $this->classify($response);
    }

    /**
     * @param array<int,string> $headers
     * @return array{status:int,body:string,errno:int,error:string,headers:array<string,string>}
     */
    private function curlPost(string $json, array $headers): array
    {
        $responseHeaders = [];
        $ch = curl_init(self::ENDPOINT);
        $options = [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $json,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => $this->settings->connectTimeout,
            CURLOPT_TIMEOUT => $this->settings->requestTimeout,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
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
        $body = curl_exec($ch);
        $errno = curl_errno($ch);
        $error = $errno !== 0 ? curl_error($ch) : '';
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);

        return ['status' => $status, 'body' => is_string($body) ? $body : '', 'errno' => $errno, 'error' => $error, 'headers' => $responseHeaders];
    }

    /** @param array<string,mixed> $res */
    private function classify(array $res): DeliveryResult
    {
        $errno = (int) ($res['errno'] ?? 0);
        if ($errno !== 0) {
            if ($errno === CURLE_OPERATION_TIMEDOUT) {
                return DeliveryResult::uncertain('request_timeout', 'The request timed out after it may have been sent; it will not be resent automatically.');
            }
            if (in_array($errno, [CURLE_SEND_ERROR, CURLE_RECV_ERROR, CURLE_PARTIAL_FILE, CURLE_GOT_NOTHING], true)) {
                return DeliveryResult::uncertain('transport_interrupted', 'The connection ended after the request may have been sent; it will not be resent automatically.');
            }
            if (in_array($errno, [CURLE_COULDNT_CONNECT, CURLE_COULDNT_RESOLVE_HOST, CURLE_COULDNT_RESOLVE_PROXY], true)) {
                return DeliveryResult::retryable('connection_failed', 'Could not connect to the email provider.');
            }
            if (in_array($errno, [CURLE_SSL_CONNECT_ERROR, CURLE_SSL_CERTPROBLEM, CURLE_SSL_CACERT, CURLE_SSL_PEER_CERTIFICATE], true)) {
                return DeliveryResult::permanent('tls_error', 'The secure connection to the email provider failed.');
            }
            return DeliveryResult::retryable('transport_error', 'The email provider could not be reached.');
        }

        $status = (int) ($res['status'] ?? 0);
        $body = (string) ($res['body'] ?? '');

        if ($status >= 200 && $status < 300) {
            $decoded = json_decode($body, true);
            $id = is_array($decoded) && is_string($decoded['messageId'] ?? null) ? trim($decoded['messageId']) : '';
            if ($id !== '') {
                return DeliveryResult::accepted($id);
            }
            return DeliveryResult::uncertain('accepted_without_id', 'The provider accepted the request but returned no message id; it will not be resent automatically.');
        }

        $headers = is_array($res['headers'] ?? null) ? $res['headers'] : [];
        $retryAfter = self::retryAfter($headers);
        $safe = $this->safeError($body, $status);

        return match (true) {
            $status === 400 => DeliveryResult::permanent('bad_request', $safe),
            $status === 401 => DeliveryResult::permanent('auth_failed', 'The email provider rejected the API credentials.'),
            $status === 403 => DeliveryResult::permanent('forbidden', 'The email provider refused the request (sender or account not authorised).'),
            $status === 404 => DeliveryResult::permanent('not_found', 'The email provider endpoint was not found.'),
            $status === 422 => DeliveryResult::permanent('unprocessable', $safe),
            $status === 429 => DeliveryResult::retryable('rate_limited', 'The email provider rate limit was reached.', $retryAfter > 0 ? $retryAfter : 30),
            $status >= 500 => DeliveryResult::retryable('provider_error', 'The email provider is temporarily unavailable (HTTP ' . $status . ').', $retryAfter),
            $status > 0 => DeliveryResult::permanent('http_error', $safe),
            default => DeliveryResult::uncertain('no_response', 'No response was received from the email provider; it will not be resent automatically.'),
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

    /** Small, sanitised, credential-free description of a provider error. */
    private function safeError(string $body, int $status): string
    {
        $message = '';
        $decoded = json_decode($body, true);
        if (is_array($decoded)) {
            $candidate = $decoded['message'] ?? ($decoded['error'] ?? '');
            if (is_string($candidate)) {
                $message = $candidate;
            }
        }
        $message = strip_tags($message);
        $message = (string) preg_replace('/\s+/', ' ', $message);
        $apiKey = $this->settings->apiKey;
        if ($apiKey !== '') {
            $message = str_replace($apiKey, '[redacted]', $message);
        }
        $message = trim(mb_substr($message, 0, 240));
        return $message !== '' ? $message : 'The email provider rejected the request (HTTP ' . $status . ').';
    }
}
