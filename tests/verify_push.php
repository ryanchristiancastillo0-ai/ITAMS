<?php
declare(strict_types=1);

/**
 * php tests/verify_push.php
 * Offline checks for the pure vanilla PHP Web Push implementation (no Composer): RFC 8291/8188 encryption,
 * RFC 8292 VAPID JWT, cURL transport classification, subscription API, settings/preferences, queue job, worker.
 * Uses in-memory SQLite + a fake HTTP client / fake push transport: no network, no real push service.
 */
define('BASE_PATH', dirname(__DIR__));
ini_set('error_log', sys_get_temp_dir() . '/itams-verify-push.log');
require BASE_PATH . '/app/Core/helpers.php';
require BASE_PATH . '/app/autoload.php';

use Itams\Contracts\AuthorizationInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\PushTransportInterface;
use Itams\Contracts\SessionGatewayInterface;
use Itams\Exceptions\ThrottledException;
use Itams\Http\ApiKernel;
use Itams\Http\Middleware\VerifyCsrfToken;
use Itams\Http\Request;
use Itams\Jobs\SendPushNotificationJob;
use Itams\Notifications\NotificationEvent;
use Itams\Push\PushResult;
use Itams\Push\PushSettings;
use Itams\Push\VapidKeys;
use Itams\Push\WebPushCrypto;
use Itams\Push\WebPushTransport;
use Itams\Queue\DatabaseQueue;
use Itams\Queue\QueueSettings;
use Itams\Queue\Worker;
use Itams\Repositories\PushDeliveryRepository;
use Itams\Repositories\PushSubscriptionRepository;
use Itams\Services\NotificationService;

$fail = 0;
$check = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $msg . PHP_EOL;
    if (!$ok) {
        $fail++;
    }
};

final class TestClock implements ClockInterface
{
    public function __construct(public DateTimeImmutable $at) {}
    public function now(): DateTimeImmutable { return $this->at; }
    public function today(): string { return $this->at->format('Y-m-d'); }
    public function advance(int $seconds): void { $this->at = $this->at->modify('+' . $seconds . ' seconds'); }
}
final class FakeAuth implements AuthorizerInterface
{
    public function __construct(public bool $in = true, public array $caps = [], public string $id = 'EMP-000001', public string $role = 'admin') {}
    public function isAuthenticated(): bool { return $this->in; }
    public function can(string $c): bool { return $this->in && in_array($c, $this->caps, true); }
    public function authorize(string $c): void {}
    public function userId(): string { return $this->in ? $this->id : ''; }
    public function userName(): string { return $this->in ? 'Test Admin' : ''; }
    public function roleId(): string { return $this->role; }
    public function roleLabel(): string { return 'Administrator'; }
    public function portalPrefix(): string { return 'admin'; }
}
final class FakePushTransport implements PushTransportInterface
{
    /** @var list<array{subscription:array<string,mixed>,payload:array<string,mixed>,options:array<string,mixed>}> */
    public array $sent = [];
    /** @var list<PushResult> */
    public array $results = [];
    public function send(array $subscription, array $payload, array $options = []): PushResult
    {
        $this->sent[] = ['subscription' => $subscription, 'payload' => $payload, 'options' => $options];
        return array_shift($this->results) ?? PushResult::accepted(201);
    }
}

// ---------- browser-like key helpers ----------
$opensslConfig = Itams\Support\OpenSslConfig::path();
$newEcKey = static function () use ($opensslConfig): array {
    $args = ['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1'];
    if ($opensslConfig !== null) { $args['config'] = $opensslConfig; }
    $key = openssl_pkey_new($args);
    $d = openssl_pkey_get_details($key)['ec'];
    $x = str_pad((string) $d['x'], 32, "\0", STR_PAD_LEFT);
    $y = str_pad((string) $d['y'], 32, "\0", STR_PAD_LEFT);
    return ['key' => $key, 'point' => "\x04" . $x . $y];
};
$browser = $newEcKey();
$browserPubB64 = WebPushCrypto::base64UrlEncode($browser['point']);
$authSecret = random_bytes(16);
$authB64 = WebPushCrypto::base64UrlEncode($authSecret);

$der = static function (int $tag, string $content): string {
    $len = strlen($content);
    if ($len < 0x80) { $l = chr($len); }
    elseif ($len < 0x100) { $l = chr(0x81) . chr($len); }
    else { $l = chr(0x82) . pack('n', $len); }
    return chr($tag) . $l . $content;
};
$spkiAlg = "\x30\x13\x06\x07\x2a\x86\x48\xce\x3d\x02\x01\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07";
$publicPem = static fn (string $point): string => "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der(0x30, $spkiAlg . $der(0x03, "\x00" . $point))), 64, "\n") . "-----END PUBLIC KEY-----\n";
$rawSigToDer = static function (string $raw) use ($der): string {
    $int = static function (string $bin): string {
        $bin = ltrim($bin, "\0");
        if ($bin === '' || ord($bin[0]) > 0x7f) { $bin = "\0" . $bin; }
        return "\x02" . chr(strlen($bin)) . $bin;
    };
    return $der(0x30, $int(substr($raw, 0, 32)) . $int(substr($raw, 32, 32)));
};

// ---------- A. RFC 8291 / 8188 encryption interoperability ----------
$payload = ['notification_id' => 'NTF-000001', 'type' => 'request', 'title' => 'Request approved', 'body' => 'Your equipment request has been approved.', 'url' => '/employee/my-requests', 'tag' => 'itams-notification-NTF-000001', 'icon' => '/assets/images/notification-icon.png'];
$payloadJson = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
$body = WebPushCrypto::encryptAes128Gcm($payloadJson, $browserPubB64, $authB64);
$salt = substr($body, 0, 16);
$rs = unpack('N', substr($body, 16, 4))[1];
$idlen = ord($body[20]);
$asPublic = substr($body, 21, $idlen);
$tail = substr($body, 21 + $idlen);
$tag = substr($tail, -16);
$cipher = substr($tail, 0, -16);
$shared = openssl_pkey_derive(openssl_pkey_get_public($publicPem($asPublic)), $browser['key'], 32);
$ikm = hash_hkdf('sha256', $shared, 32, "WebPush: info\x00" . $browser['point'] . $asPublic, $authSecret);
$cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\x00", $salt);
$nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\x00", $salt);
$plain = openssl_decrypt($cipher, 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
$check($rs === 4096 && $idlen === 65 && strlen($asPublic) === 65 && $asPublic[0] === "\x04", 'aes128gcm header: salt(16) + rs=4096 + idlen=65 + ephemeral public key');
$check($plain !== false && substr($plain, -1) === "\x02" && substr($plain, 0, -1) === $payloadJson, 'browser-side decryption (ECDH + HKDF + AES-128-GCM) recovers the exact payload JSON');
$tampered = substr($cipher, 0, -1) . chr(ord(substr($cipher, -1)) ^ 1) . $tag;
$check(openssl_decrypt($tampered, 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag) === false, 'tampered ciphertext fails authentication (GCM tag)');
$check(str_contains($body, $payloadJson) === false, 'payload is not stored in plain text inside the encrypted body');
$rejected = false;
try { WebPushCrypto::encryptAes128Gcm(str_repeat('x', 5000), $browserPubB64, $authB64); } catch (ErrorException $e) { $rejected = true; }
$check($rejected, 'oversized payload is rejected before encryption (single-record limit)');
$rejected = false;
try { WebPushCrypto::encryptAes128Gcm('x', 'not-a-key', $authB64); } catch (ErrorException $e) { $rejected = true; }
$check($rejected, 'invalid browser public key is rejected');

// ---------- B. RFC 8292 VAPID ----------
$vapid = VapidKeys::generate();
$check(WebPushCrypto::isValidVapidPublicKey($vapid['publicKey']) && WebPushCrypto::isValidVapidPrivateKey($vapid['privateKey']), 'native OpenSSL generates valid 65-byte public / 32-byte private VAPID keys');
$authHeader = WebPushCrypto::vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', 'mailto:admin@example.com', $vapid['publicKey'], $vapid['privateKey']);
$m = [];
$check(preg_match('/^vapid t=([^,]+), k=(.+)$/', $authHeader, $m) === 1 && $m[2] === $vapid['publicKey'], 'Authorization uses RFC 8292 vapid t=<JWT>, k=<public key>');
[$h64, $p64, $s64] = explode('.', $m[1]);
$header = json_decode(WebPushCrypto::base64UrlDecode($h64), true);
$claims = json_decode(WebPushCrypto::base64UrlDecode($p64), true);
$sigRaw = WebPushCrypto::base64UrlDecode($s64);
$verify = openssl_verify($h64 . '.' . $p64, $rawSigToDer($sigRaw), $publicPem(WebPushCrypto::base64UrlDecode($vapid['publicKey'])), OPENSSL_ALGO_SHA256);
$check($verify === 1 && strlen($sigRaw) === 64, 'VAPID JWT ES256 signature verifies with the public key (raw R||S 64 bytes)');
$check(($header['alg'] ?? '') === 'ES256' && ($header['typ'] ?? '') === 'JWT', 'VAPID JWT header is ES256/JWT');
$check(($claims['aud'] ?? '') === 'https://fcm.googleapis.com' && ($claims['sub'] ?? '') === 'mailto:admin@example.com'
    && ($claims['exp'] ?? 0) > time() + 3600 && ($claims['exp'] ?? 0) <= time() + 86400, 'VAPID JWT claims: audience origin, subject, exp within 24 hours');

// ---------- C. Transport payload + failure classification (fake HTTP) ----------
$settings = new PushSettings(true, 'mailto:admin@example.com', $vapid['publicKey'], $vapid['privateKey'], 3600, 3, 10, '/assets/images/notification-icon.png');
$captured = [];
$fakeHttp = static function (string $endpoint, array $headers, string $body) use (&$captured): array {
    $captured = ['endpoint' => $endpoint, 'headers' => $headers, 'body' => $body];
    return ['status' => 201, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []];
};
$transport = new WebPushTransport($settings, $fakeHttp);
$sub = ['endpoint' => 'https://fcm.googleapis.com/fcm/send/token123', 'p256dh' => $browserPubB64, 'auth' => $authB64, 'content_encoding' => 'aes128gcm'];
$res = $transport->send($sub, $payload, ['ttl' => 120, 'urgency' => 'high']);
$headerMap = [];
foreach ($captured['headers'] ?? [] as $line) { [$k, $v] = array_pad(explode(':', $line, 2), 2, ''); $headerMap[strtolower(trim($k))] = trim($v); }
$check($res->outcome === PushResult::ACCEPTED && $res->providerStatus === 201, 'HTTP 201 from push service -> accepted');
$check(($headerMap['content-encoding'] ?? '') === 'aes128gcm' && ($headerMap['content-type'] ?? '') === 'application/octet-stream'
    && ($headerMap['ttl'] ?? '') === '120' && ($headerMap['urgency'] ?? '') === 'high', 'request headers: aes128gcm, octet-stream, TTL, Urgency');
$check(str_starts_with($headerMap['authorization'] ?? '', 'vapid t=') && ($headerMap['crypto-key'] ?? '') === '', 'request sends RFC 8292 vapid Authorization (no legacy Crypto-Key needed for aes128gcm)');
$check(strlen($captured['body'] ?? '') > 100 && substr($captured['body'], -16) !== $payloadJson, 'request body is the encrypted aes128gcm record');

$networkCases = [
    ['HTTP 400', ['status' => 400, 'errno' => 0], PushResult::PERMANENT, 'bad_request', false],
    ['HTTP 401', ['status' => 401, 'errno' => 0], PushResult::PERMANENT, 'auth_failed', false],
    ['HTTP 403', ['status' => 403, 'errno' => 0], PushResult::PERMANENT, 'auth_failed', false],
    ['HTTP 404', ['status' => 404, 'errno' => 0], PushResult::PERMANENT, 'subscription_expired', true],
    ['HTTP 410', ['status' => 410, 'errno' => 0], PushResult::PERMANENT, 'subscription_expired', true],
    ['HTTP 413', ['status' => 413, 'errno' => 0], PushResult::PERMANENT, 'payload_too_large', false],
    ['HTTP 422', ['status' => 422, 'errno' => 0], PushResult::PERMANENT, 'unprocessable', false],
    ['HTTP 429', ['status' => 429, 'errno' => 0, 'headers' => ['Retry-After' => '45']], PushResult::RETRYABLE, 'rate_limited', false],
    ['HTTP 500', ['status' => 500, 'errno' => 0], PushResult::RETRYABLE, 'provider_error', false],
    ['HTTP 503', ['status' => 503, 'errno' => 0], PushResult::RETRYABLE, 'provider_error', false],
    ['HTTP 302 redirect', ['status' => 302, 'errno' => 0], PushResult::PERMANENT, 'unexpected_redirect', false],
    ['no response', ['status' => 0, 'errno' => 0], PushResult::UNCERTAIN, 'no_response', false],
    ['cURL timeout', ['status' => 0, 'errno' => CURLE_OPERATION_TIMEDOUT], PushResult::UNCERTAIN, 'request_timeout', false],
    ['cURL receive error', ['status' => 0, 'errno' => CURLE_RECV_ERROR], PushResult::UNCERTAIN, 'transport_interrupted', false],
    ['cURL cannot connect', ['status' => 0, 'errno' => CURLE_COULDNT_CONNECT], PushResult::RETRYABLE, 'connection_failed', false],
    ['cURL TLS failure', ['status' => 0, 'errno' => CURLE_SSL_CONNECT_ERROR], PushResult::PERMANENT, 'tls_error', false],
];
foreach ($networkCases as [$label, $response, $outcome, $code, $expired]) {
    $cap = [];
    $t = new WebPushTransport($settings, static function () use (&$cap, $response): array {
        $cap[] = 1;
        return $response + ['body' => '', 'error' => '', 'headers' => []];
    });
    $r = $t->send($sub, $payload);
    $extra = $label === 'HTTP 429' ? $r->retryAfterSeconds === 45 : true;
    $check($r->outcome === $outcome && $r->errorCode === $code && $r->subscriptionExpired === $expired && $extra, 'network: ' . $label . ' -> ' . $outcome . ' (' . $code . ')');
}

$noHttp = [];
$t = new WebPushTransport($settings, static function () use (&$noHttp): array { $noHttp[] = 1; return ['status' => 201, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []]; });
foreach ([
    'non-https endpoint' => ['endpoint' => 'http://fcm.googleapis.com/x'],
    'localhost endpoint' => ['endpoint' => 'https://localhost/x'],
    'private host endpoint' => ['endpoint' => 'https://127.0.0.1/x'],
    'unlisted provider host' => ['endpoint' => 'https://evil.example.com/push'],
    'lookalike google host' => ['endpoint' => 'https://jmt17.google.com.evil.test/push'],
    'endpoint with credentials' => ['endpoint' => 'https://user:pass@fcm.googleapis.com/x'],
    'endpoint with port' => ['endpoint' => 'https://fcm.googleapis.com:8443/x'],
] as $label => $override) {
    $r = $t->send($override + $sub, $payload);
    $check($r->outcome === PushResult::PERMANENT && in_array($r->errorCode, ['invalid_endpoint'], true), 'SSRF guard: ' . $label . ' rejected');
}
$jmtCap = [];
$jmtTransport = new WebPushTransport($settings, static function (string $endpoint) use (&$jmtCap): array { $jmtCap[] = $endpoint; return ['status' => 201, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []]; });
$r = $jmtTransport->send(['endpoint' => 'https://jmt17.google.com/fcm/send/chrome-endpoint'] + $sub, $payload);
$check($r->isAccepted() && $jmtCap === ['https://jmt17.google.com/fcm/send/chrome-endpoint'], 'Chrome regional endpoint host (jmtN.google.com) is accepted by the provider allowlist');
$r = $t->send(['endpoint' => $sub['endpoint'], 'p256dh' => 'bad', 'auth' => $authB64, 'content_encoding' => 'aes128gcm'], $payload);
$check($r->outcome === PushResult::PERMANENT && $r->errorCode === 'invalid_subscription' && $noHttp === [], 'invalid subscription keys rejected before any request');
$r = $t->send(['content_encoding' => 'aesgcm'] + $sub, $payload);
$check($r->outcome === PushResult::PERMANENT && $r->errorCode === 'unsupported_content_encoding', 'legacy aesgcm subscription rejected (aes128gcm only)');
$r = $t->send($sub, ['title' => str_repeat('x', 5000)]);
$check($r->outcome === PushResult::PERMANENT && $r->errorCode === 'payload_too_large' && $noHttp === [], 'oversized payload rejected before any request');
$badKeys = new PushSettings(true, 'mailto:admin@example.com', 'not-a-valid-key', 'bad', 3600, 3, 10, '/assets/images/notification-icon.png');
$r = (new WebPushTransport($badKeys, static function () use (&$noHttp): array { $noHttp[] = 1; return ['status' => 201, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []]; }))->send($sub, $payload);
$check($r->outcome === PushResult::PERMANENT && $r->errorCode === 'config_invalid' && $noHttp === [], 'invalid VAPID keys -> permanent config_invalid, no request');
$disabledSettings = new PushSettings(false, 'mailto:admin@example.com', $vapid['publicKey'], $vapid['privateKey'], 3600, 3, 10, '/assets/images/notification-icon.png');
$r = (new WebPushTransport($disabledSettings, static function () use (&$noHttp): array { $noHttp[] = 1; return ['status' => 201, 'body' => '', 'errno' => 0, 'error' => '', 'headers' => []]; }))->send($sub, $payload);
$check($r->outcome === PushResult::PERMANENT && $r->errorCode === 'config_invalid' && $noHttp === [], 'WEB_PUSH_ENABLED=false -> permanent config_invalid, no request');

// ---------- wire the real application on an in-memory SQLite database ----------
$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$pdo->exec('PRAGMA foreign_keys = ON');
$pdo->exec((string) file_get_contents(__DIR__ . '/fixtures/sqlite_schema.sql'));
$pdo->exec("INSERT INTO locations VALUES ('LOC-01','Main Office','Site',NULL)");
$pdo->exec("INSERT INTO departments VALUES ('DEP-01','Information Technology','LOC-01',1)");
$pdo->exec("INSERT INTO employees VALUES
 ('EMP-000001','Adrian Mendoza','DEP-01','IT Manager','adrian@itams.test',NULL,NULL,'active','2020-01-15'),
 ('EMP-000002','Joshua Garcia','DEP-01','IT Staff','joshua@itams.test',NULL,NULL,'active','2021-03-01'),
 ('EMP-000003','Camille Reyes','DEP-01','Accountant','camille@itams.test',NULL,NULL,'active','2022-06-01'),
 ('EMP-000004','Leaver Lee','DEP-01','Clerk','leaver@itams.test',NULL,NULL,'inactive','2019-02-02')");
$pdo->exec("INSERT INTO users (id, employee_id, email, role_id, status, password_hash, last_login_at, created_at) VALUES
 ('USR-1','EMP-000001','adrian@itams.test','admin','Active',NULL,'2026-12-20','2020-01-15'),
 ('USR-2','EMP-000002','joshua@itams.test','it_staff','Active',NULL,'2026-12-20','2021-03-01'),
 ('USR-3','EMP-000003','camille@itams.test','employee','Active',NULL,'2026-12-20','2022-06-01'),
 ('USR-4','EMP-000004','leaver@itams.test','employee','Active',NULL,'2026-12-20','2019-02-02')");

$container = require BASE_PATH . '/app/bootstrap.php';
$clock = new TestClock(new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC')));
$auth = new FakeAuth(true, ['settings.own', 'notifications.view'], 'EMP-000001', 'admin');
$transport = new FakePushTransport();
$queueSettings = new QueueSettings('database', 'notifications', 3, 1, 120, [30, 120], 100, 3600);
$container->instance(PDO::class, $pdo);
$container->instance(ClockInterface::class, $clock);
$container->instance(AuthorizerInterface::class, $auth);
$container->instance(VerifyCsrfToken::class, new VerifyCsrfToken('tok'));
$container->instance(PushSettings::class, $settings);
$container->instance(QueueSettings::class, $queueSettings);
$container->instance(PushTransportInterface::class, $transport);
$kernel = $container->get(ApiKernel::class);

$call = static function (string $method, string $path, array $body = [], bool $csrf = true, array $query = []) use ($kernel): array {
    $r = $kernel->handle(new Request($method, $path, $query, $body, $csrf ? ['x-csrf-token' => 'tok'] : []));
    return [$r->status, json_decode(json_encode($r->body), true)];
};
$count = static fn (string $sql): int => (int) $pdo->query($sql)->fetchColumn();
$reset = static function () use ($pdo): void {
    foreach (['push_deliveries', 'push_subscriptions', 'jobs', 'failed_jobs', 'notifications', 'notification_preferences'] as $table) {
        $pdo->exec('DELETE FROM ' . $table);
    }
};
$resetAll = static function () use ($pdo, $auth, $clock, $transport): void {
    $auth->in = true;
    $auth->id = 'EMP-000001';
    $auth->role = 'admin';
    $clock->at = new DateTimeImmutable('2026-12-21 10:00:00', new DateTimeZone('UTC'));
    $transport->sent = [];
    $transport->results = [];
    $_SESSION = [];
};
$_SESSION = [];
$makeSubBody = static function (string $endpoint, string $label = 'Windows device'): array {
    global $browserPubB64, $authB64;
    return [
        'endpoint' => $endpoint,
        'expirationTime' => null,
        'keys' => ['p256dh' => $browserPubB64, 'auth' => $authB64],
        'content_encoding' => 'aes128gcm',
        'device_name' => $label,
        'browser_name' => 'Chrome',
    ];
};
$hashOf = static fn (string $endpoint): string => hash('sha256', $endpoint);
$EP1 = 'https://fcm.googleapis.com/fcm/send/device-one';
$EP2 = 'https://updates.push.services.mozilla.com/wpush/v2/device-two';
$subsRepo = new PushSubscriptionRepository($pdo);
$deliveriesRepo = new PushDeliveryRepository($pdo);
$queue = new DatabaseQueue($pdo, $queueSettings);
$worker = new Worker($queue, $queueSettings, [SendPushNotificationJob::TYPE => $container->get(SendPushNotificationJob::class)], $clock);
$notificationService = $container->get(NotificationService::class);
$makeEvent = static fn (string $key): NotificationEvent => new NotificationEvent(
    key: $key, type: 'assignment', category: 'assignment', title: 'New asset assigned',
    message: 'A new asset has been assigned to your account.', priority: 'high', actorId: 'EMP-000002',
    referenceType: 'assignment', referenceId: 'ASG-1', path: '/assignments/ASG-1', employeePath: '/my-assets',
    toEmployees: ['EMP-000001'], toRoles: [],
);

// ---------- D. Subscription API + ownership + validation ----------
$reset(); $resetAll();
$auth->in = false;
$check($call('GET', '/api/push/public-key')[0] === 401, 'signed-out request to push API -> 401');
$auth->in = true;

[$s, $b] = $call('GET', '/api/push/public-key');
$check($s === 200 && $b['data']['enabled'] === true && $b['data']['publicKey'] === $vapid['publicKey']
    && !str_contains(json_encode($b), $vapid['privateKey']) && !array_key_exists('privateKey', $b['data']),
    'GET /api/push/public-key returns only the VAPID public key (never the private key)');

[$s, $b] = $call('GET', '/api/push/status');
$check($s === 200 && $b['data']['configured'] === true && $b['data']['pushEnabled'] === true
    && $b['data']['currentDevice'] === ['registered' => false, 'enabled' => false] && $b['data']['activeDevices'] === 0,
    'GET /api/push/status: configured, account switch on, no device yet');

$check($call('POST', '/api/push/subscribe', $makeSubBody($EP1), false)[0] === 419, 'subscribe without CSRF token -> 419');

foreach ([
    'http endpoint' => ['endpoint' => 'http://fcm.googleapis.com/x'],
    'unlisted provider' => ['endpoint' => 'https://evil.example.com/x'],
    'localhost' => ['endpoint' => 'https://localhost/x'],
] as $label => $override) {
    [$s, $b] = $call('POST', '/api/push/subscribe', $override + $makeSubBody($EP1));
    $check($s === 422 && isset($b['fields']['endpoint']), 'subscribe rejects ' . $label . ' (SSRF guard)');
}
$badKeys = $makeSubBody($EP1);
$badKeys['keys']['p256dh'] = 'short';
[$s, $b] = $call('POST', '/api/push/subscribe', $badKeys);
$check($s === 422 && isset($b['fields']['keys']), 'subscribe rejects invalid browser public key');
$badAuth = $makeSubBody($EP1);
$badAuth['keys']['auth'] = WebPushCrypto::base64UrlEncode('too-short');
[$s, $b] = $call('POST', '/api/push/subscribe', $badAuth);
$check($s === 422 && isset($b['fields']['keys']), 'subscribe rejects invalid auth secret length');
[$s, $b] = $call('POST', '/api/push/subscribe', ['content_encoding' => 'aesgcm'] + $makeSubBody($EP1));
$check($s === 422 && isset($b['fields']['content_encoding']) && $count('SELECT COUNT(*) FROM push_subscriptions') === 0, 'subscribe rejects legacy aesgcm encoding and stores nothing');

[$s, $b] = $call('POST', '/api/push/subscribe', $makeSubBody($EP1, 'Office PC') + ['employee_id' => 'EMP-000003']);
$subId1 = (int) ($b['data']['subscription_id'] ?? 0);
$row = $pdo->query('SELECT * FROM push_subscriptions')->fetch();
$check($s === 200 && ($b['data']['registered'] ?? false) === true && $subId1 > 0 && $row !== false
    && $row['employee_id'] === 'EMP-000001' && (int) $row['enabled'] === 1 && $row['endpoint'] === $EP1
    && $row['endpoint_hash'] === $hashOf($EP1) && $row['p256dh'] === $browserPubB64 && $row['auth'] === $authB64
    && !str_contains(json_encode($b), $EP1) && !str_contains(json_encode($b), $browserPubB64) && !str_contains(json_encode($b), $authB64),
    'subscribe stores the endpoint/keys for the SESSION user only (body employee_id ignored, no secrets echoed)');

[$s, $b] = $call('POST', '/api/push/subscribe', $makeSubBody($EP1, 'Renamed device'));
$check($s === 200 && $count('SELECT COUNT(*) FROM push_subscriptions') === 1
    && $pdo->query('SELECT device_name FROM push_subscriptions')->fetchColumn() === 'Renamed device', 'duplicate subscribe updates the same row (no duplicate subscription)');

[$s, $b] = $call('GET', '/api/push/status', [], true, ['endpoint_hash' => $hashOf($EP1)]);
$check($s === 200 && $b['data']['currentDevice'] === ['registered' => true, 'enabled' => true] && $b['data']['activeDevices'] === 1,
    'status identifies this browser by endpoint hash (never by sending the endpoint URL)');

$check($call('POST', '/api/push/subscribe', $makeSubBody($EP2))[0] === 200 && $count('SELECT COUNT(*) FROM push_subscriptions WHERE employee_id=\'EMP-000001\' AND enabled=1') === 2, 'second device creates a second active subscription');

$resetAll();
$auth->id = 'EMP-000003'; $auth->role = 'employee';
$check($call('POST', '/api/push/subscribe', $makeSubBody($EP1, 'Shared PC'))[0] === 200, 'another employee signing in on the same browser re-registers it');
$owner = $pdo->query("SELECT employee_id FROM push_subscriptions WHERE endpoint_hash='" . $hashOf($EP1) . "'")->fetchColumn();
$check($owner === 'EMP-000003' && $count("SELECT COUNT(*) FROM push_subscriptions WHERE endpoint_hash='" . $hashOf($EP1) . "'") === 1, 'shared browser endpoint moves to the new account (never active for two accounts at once)');

$auth->id = 'EMP-000001'; $auth->role = 'admin';
[$s, $b] = $call('POST', '/api/push/unsubscribe', ['endpoint_hash' => $hashOf($EP1)]);
$check($s === 200 && ($b['data']['changed'] ?? true) === false && $count("SELECT COUNT(*) FROM push_subscriptions WHERE employee_id='EMP-000003' AND enabled=1") === 1, 'a user cannot revoke another account\'s subscription');
$check($count("SELECT COUNT(*) FROM push_subscriptions WHERE employee_id='EMP-000001' AND enabled=1") === 1, 'the other device of the first user is untouched (multi-device preserved)');

$auth->id = 'EMP-000003'; $auth->role = 'employee';
[$s, $b] = $call('POST', '/api/push/unsubscribe', ['endpoint_hash' => $hashOf($EP1)]);
$check($s === 200 && ($b['data']['enabled'] ?? true) === false && $count("SELECT COUNT(*) FROM push_subscriptions WHERE endpoint_hash='" . $hashOf($EP1) . "' AND enabled=0") === 1, 'unsubscribe disables this browser subscription for its owner');
$auth->id = 'EMP-000001'; $auth->role = 'admin';

// preferences + test notification
$reset(); $resetAll();
$prefSub = $call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$prefSubId = (int) ($prefSub[1]['data']['subscription_id'] ?? 0);
[$s, $b] = $call('GET', '/api/notifications/preferences');
$check($s === 200 && $b['data']['pushEnabled'] === true, 'existing notification preferences API exposes pushEnabled (default on)');
[$s, $b] = $call('PUT', '/api/notifications/preferences', ['pushEnabled' => false]);
$check($s === 200 && $b['data']['pushEnabled'] === false && (int) $pdo->query("SELECT push_enabled FROM notification_preferences WHERE employee_id='EMP-000001'")->fetchColumn() === 0, 'account-wide push switch can be turned off');
[$s, $b] = $call('POST', '/api/push/test', ['endpoint_hash' => $hashOf($EP1)]);
$check($s === 409 && $count('SELECT COUNT(*) FROM jobs') === 0, 'test push is refused while the account-wide switch is off');
$call('PUT', '/api/notifications/preferences', ['pushEnabled' => true]);

[$s, $b] = $call('POST', '/api/push/test', ['endpoint_hash' => $hashOf($EP1), 'user_id' => 'EMP-000003']);
$notif = $pdo->query('SELECT * FROM notifications')->fetch();
$delivery = $pdo->query('SELECT * FROM push_deliveries')->fetch();
$job = $pdo->query('SELECT * FROM jobs')->fetch();
$payloadKeys = array_keys((array) json_decode((string) ($job['payload'] ?? '{}'), true));
$check($s === 200 && ($b['data']['queued'] ?? false) === true && ($b['data']['status'] ?? '') === 'queued'
    && $notif !== false && $notif['to_employee_id'] === 'EMP-000001' && $notif['type'] === 'system' && $notif['title'] === 'Test push notification',
    'test push creates a real notification for the signed-in user only (target user cannot be chosen by the client)');
$check($delivery !== false && $delivery['notification_id'] === $notif['id'] && (int) $delivery['subscription_id'] === $prefSubId && $delivery['status'] === 'queued'
    && $job !== false && $job['job_type'] === 'push.send' && $job['queue'] === 'notifications' && $payloadKeys === ['delivery_id']
    && !str_contains((string) $job['payload'], $browserPubB64) && !str_contains((string) $job['payload'], $authB64),
    'test push queues delivery + job with only delivery_id in the payload (no secrets)');
[$s, $b] = $call('GET', '/api/push/status', [], true, ['endpoint_hash' => $hashOf($EP1)]);
$check($s === 200 && ($b['data']['lastDelivery']['status'] ?? '') === 'queued', 'GET /api/push/status includes the latest delivery state for the settings diagnostics');

$beforeJobs = $count('SELECT COUNT(*) FROM jobs');
[$s, $b] = $call('POST', '/api/push/test', ['endpoint_hash' => str_repeat('a', 64)]);
$check($s === 409 && $count('SELECT COUNT(*) FROM jobs') === $beforeJobs, 'test push refuses an unknown / other-device endpoint hash');

$_SESSION = ['push_throttle' => ['test' => array_fill(0, 5, time())]];
[$s, $b] = $call('POST', '/api/push/test', ['endpoint_hash' => $hashOf($EP1)]);
$check($s === 429, 'test push endpoint is rate limited per session');
$_SESSION = [];

$disabledService = new \Itams\Services\Push\PushSubscriptionService($auth, $disabledSettings, $subsRepo, $container->get(\Itams\Contracts\NotificationRepositoryInterface::class), $notificationService, $clock);
$disabledBlocked = false;
try { $disabledService->subscribe($makeSubBody($EP2)); } catch (\Itams\Exceptions\RuleViolationException $e) { $disabledBlocked = true; }
$check($disabledBlocked && $disabledService->publicConfig() === ['enabled' => false, 'publicKey' => null], 'WEB_PUSH_ENABLED=false: public config exposes nothing and subscribe is refused safely');

// ---------- E. NotificationService -> push dispatch -> worker ----------
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1, 'Office PC'));
$call('POST', '/api/push/subscribe', $makeSubBody($EP2, 'Laptop'));
$created = $notificationService->notify($makeEvent('assignment.assigned:ASG-1:EMP-000001'));
$notif = $pdo->query('SELECT * FROM notifications')->fetch();
$check($created === 1 && $count('SELECT COUNT(*) FROM push_deliveries WHERE status=\'queued\'') === 2 && $count("SELECT COUNT(*) FROM jobs WHERE job_type='push.send' AND status='pending' AND queue='notifications'") === 2,
    'NotificationService::notify creates one delivery + one queued push job per active device subscription');
$check($count("SELECT COUNT(*) FROM jobs WHERE dedupe_key LIKE 'push:delivery:%'") === 2, 'push jobs carry a unique dedupe key per delivery');
$dup = $notificationService->notify($makeEvent('assignment.assigned:ASG-1:EMP-000001'));
$check($dup === 0 && $count('SELECT COUNT(*) FROM push_deliveries') === 2 && $count('SELECT COUNT(*) FROM jobs') === 2, 'same notification event is not dispatched twice (event key + delivery unique key)');

$stats = $worker->run(['once' => true]);
$acceptedDeliveries = $count("SELECT COUNT(*) FROM push_deliveries WHERE status='accepted' AND provider_status=201 AND accepted_at='2026-12-21 10:00:00'");
$sentPayload = $transport->sent[0]['payload'] ?? [];
$check($stats['processed'] === 1 && $stats['succeeded'] === 1 && $acceptedDeliveries === 1 && $count('SELECT COUNT(*) FROM jobs') === 1, 'worker delivers the first push job -> delivery accepted (provider 201), job removed');
$check(($sentPayload['title'] ?? '') === 'New asset assigned' && ($sentPayload['body'] ?? '') === 'A new asset has been assigned to your account.'
    && ($sentPayload['notification_id'] ?? '') === $notif['id'] && ($sentPayload['tag'] ?? '') === 'itams-notification-' . $notif['id']
    && ($sentPayload['icon'] ?? '') === '/assets/images/notification-icon.png' && ($sentPayload['type'] ?? '') === 'assignment'
    && $transport->sent[0]['options'] === ['ttl' => 3600, 'urgency' => 'high'],
    'push payload: small structured JSON with title, body, notification id, tag, icon, type and role URL; TTL/urgency set');
$check(($transport->sent[0]['subscription']['content_encoding'] ?? '') === 'aes128gcm'
    && !str_contains(json_encode($sentPayload), $authB64) && !str_contains(json_encode($sentPayload), $browserPubB64)
    && !str_contains(json_encode($sentPayload), $vapid['privateKey']), 'push payload contains no subscription secrets or VAPID private key');

$stats = $worker->run(['once' => true]);
$urls = array_map(static fn ($s) => $s['payload']['url'] ?? '', $transport->sent);
$check($stats['processed'] === 1 && $stats['succeeded'] === 1 && $count("SELECT COUNT(*) FROM push_deliveries WHERE status='accepted'") === 2 && $count('SELECT COUNT(*) FROM jobs') === 0,
    'second device receives its own job; both deliveries accepted');
$maskedAssignmentUrl = '/admin' . mask_record_url('/assignments/ASG-1');
$check(in_array($maskedAssignmentUrl, $urls, true) && !in_array('/admin/assignments/ASG-1', $urls, true) && count($transport->sent) === 2, 'click destination masks the record ID and keeps the role portal prefix');

// notification click URL for an employee
$reset(); $resetAll();
$auth->id = 'EMP-000003'; $auth->role = 'employee';
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$notificationService->notify(new NotificationEvent(key: 'request.approved:REQ-1:EMP-000003', type: 'request', category: 'success', title: 'Request approved', message: 'Your equipment request has been approved.', path: '/requests/REQ-1', employeePath: '/my-requests', toEmployees: ['EMP-000003']));
$worker->run(['once' => true]);
$check(($transport->sent[0]['payload']['url'] ?? '') === '/employee/my-requests', 'employee push URL uses /employee + employee_path (role-specific routing)');
$auth->id = 'EMP-000001'; $auth->role = 'admin';

// retries + max attempts + failed_jobs
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = [
    PushResult::retryable(503, 'provider_error', 'temporary 1'),
    PushResult::retryable(503, 'provider_error', 'temporary 2'),
    PushResult::retryable(503, 'provider_error', 'temporary 3'),
];
$transport->sent = [];
$notificationService->notify($makeEvent('retry:event:1'));
$jobIdBefore = (int) $pdo->query('SELECT id FROM jobs')->fetchColumn();
$s1 = $worker->run(['once' => true]);
$del = $pdo->query('SELECT * FROM push_deliveries')->fetch();
$avail1 = (string) $pdo->query('SELECT available_at FROM jobs')->fetchColumn();
$check($s1['retried'] === 1 && $del['status'] === 'retrying' && $count("SELECT COUNT(*) FROM jobs WHERE status='pending' AND attempts=1") === 1
    && $avail1 > '2026-12-21 10:00:00' && $avail1 <= '2026-12-21 10:01:00', 'retryable push failure marks retrying and releases the job with backoff');
$clock->advance(60);
$s2 = $worker->run(['once' => true]);
$check($s2['retried'] === 1 && $count("SELECT COUNT(*) FROM jobs WHERE status='pending' AND attempts=2") === 1, 'second attempt retried');
$clock->advance(200);
$s3 = $worker->run(['once' => true]);
$del = $pdo->query('SELECT * FROM push_deliveries')->fetch();
$failed = $pdo->query('SELECT * FROM failed_jobs')->fetch();
$check($s3['failed'] === 1 && $del['status'] === 'failed' && (int) $del['attempts'] === 3
    && $failed !== false && $failed['error_code'] === 'provider_error' && (int) $failed['original_job_id'] === $jobIdBefore
    && $count('SELECT COUNT(*) FROM jobs') === 0 && count($transport->sent) === 3, 'after max attempts the delivery is failed and the job moved to failed_jobs');

// provider Retry-After
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = [PushResult::retryable(429, 'rate_limited', 'slow down', 60)];
$transport->sent = [];
$notificationService->notify($makeEvent('retryafter:event:1'));
$worker->run(['once' => true]);
$avail = (string) $pdo->query('SELECT available_at FROM jobs')->fetchColumn();
$check($avail === '2026-12-21 10:01:00', 'provider Retry-After (60s) is honoured for the next attempt');

// expired subscription 410 disables subscription; auth failure keeps it
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = [PushResult::permanent(410, 'subscription_expired', 'expired', true)];
$transport->sent = [];
$notificationService->notify($makeEvent('expired:event:1'));
$stats = $worker->run(['once' => true]);
$subRow = $pdo->query('SELECT * FROM push_subscriptions')->fetch();
$check($stats['failed'] === 1 && $subRow['enabled'] === 0 && $subRow['revoked_at'] !== null
    && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='subscription_expired'") === 1
    && $pdo->query('SELECT status FROM push_deliveries')->fetchColumn() === 'failed', 'HTTP 410 expired subscription: delivery failed, subscription disabled, job failed (no endless retries)');

$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = [PushResult::permanent(401, 'auth_failed', 'bad vapid')];
$transport->sent = [];
$notificationService->notify($makeEvent('auth:event:1'));
$stats = $worker->run(['once' => true]);
$check($stats['failed'] === 1 && (int) $pdo->query('SELECT enabled FROM push_subscriptions')->fetchColumn() === 1
    && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='auth_failed'") === 1, 'HTTP 401 auth failure fails the job but does NOT delete the valid subscription');

$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = [PushResult::uncertain(null, 'request_timeout', 'timeout after send')];
$transport->sent = [];
$notificationService->notify($makeEvent('uncertain:event:1'));
$stats = $worker->run(['once' => true]);
$check($stats['uncertain'] === 1 && $pdo->query('SELECT status FROM push_deliveries')->fetchColumn() === 'uncertain'
    && $count('SELECT COUNT(*) FROM jobs') === 0 && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='request_timeout'") === 1
    && count($transport->sent) === 1, 'uncertain delivery is recorded as uncertain and never automatically resent');

// eligibility re-checks at processing time
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('owner:event:1'));
$auth->id = 'EMP-000002'; $auth->role = 'it_staff';
$call('POST', '/api/push/subscribe', $makeSubBody($EP1, 'shared'));
$auth->id = 'EMP-000001'; $auth->role = 'admin';
$worker->run(['once' => true]);
$check($pdo->query('SELECT status FROM push_deliveries')->fetchColumn() === 'skipped'
    && $pdo->query('SELECT error_code FROM push_deliveries')->fetchColumn() === 'ownership_mismatch'
    && $count('SELECT COUNT(*) FROM jobs') === 0 && count($transport->sent) === 0, 'account switch before delivery: ownership re-check skips it (no cross-account leak)');

$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('pref:event:1'));
$call('PUT', '/api/notifications/preferences', ['pushEnabled' => false]);
$worker->run(['once' => true]);
$check($pdo->query('SELECT error_code FROM push_deliveries')->fetchColumn() === 'preferences_disabled' && count($transport->sent) === 0, 'turning the account switch off before delivery skips the push');

$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$notificationService->notify($makeEvent('muted:event:1'));
$call('PUT', '/api/notifications/preferences', ['mutedTypes' => ['assignment']]);
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('muted:event:2'));
$check($count('SELECT COUNT(*) FROM push_deliveries') === 1 && $count("SELECT COUNT(*) FROM jobs WHERE job_type='push.send'") === 1, 'muted category: new notifications queue no push jobs');
$worker->run(['once' => true]);
$check($pdo->query('SELECT error_code FROM push_deliveries')->fetchColumn() === 'preferences_disabled' && count($transport->sent) === 0, 'muted category is also re-checked at delivery time (pre-existing queued delivery skipped)');

$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('stale:event:1'));
$clock->advance(3700);
$worker->run(['once' => true]);
$check($pdo->query('SELECT error_code FROM push_deliveries')->fetchColumn() === 'expired_notification' && count($transport->sent) === 0, 'notification older than TTL relevance window is skipped, not delivered');

$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('inactive:event:1'));
$call('POST', '/api/push/unsubscribe', ['endpoint_hash' => $hashOf($EP1)]);
$worker->run(['once' => true]);
$check($pdo->query('SELECT error_code FROM push_deliveries')->fetchColumn() === 'subscription_inactive' && count($transport->sent) === 0, 'unsubscribed device before delivery is skipped');

$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('inactiveuser:event:1'));
$pdo->exec("UPDATE employees SET status='inactive' WHERE id='EMP-000001'");
$worker->run(['once' => true]);
$pdo->exec("UPDATE employees SET status='active' WHERE id='EMP-000001'");
$check($pdo->query('SELECT error_code FROM push_deliveries')->fetchColumn() === 'recipient_inactive' && count($transport->sent) === 0, 'deactivated recipient account is skipped at delivery time');

// transaction rollback: notification + delivery + job disappear together
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$tx = $container->get(\Itams\Contracts\TransactionManagerInterface::class);
$threw = false;
try {
    $tx->run(function () use ($notificationService, $makeEvent): void {
        $notificationService->notify($makeEvent('rollback:event:1'));
        throw new RuntimeException('business change failed');
    });
} catch (RuntimeException $e) { $threw = true; }
$check($threw && $count('SELECT COUNT(*) FROM notifications') === 0 && $count('SELECT COUNT(*) FROM push_deliveries') === 0 && $count('SELECT COUNT(*) FROM jobs') === 0,
    'rolled-back business transaction leaves no notification, no push delivery and no job');

// stale reservation recovery
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('stalejob:event:1'));
$pdo->exec("UPDATE jobs SET status='reserved', reserved_at='2026-12-21 09:00:00', reserved_by='dead', reservation_token='stale-token-1', attempts=1");
$stats = $worker->run(['once' => true]);
$check($stats['recovered'] === 1 && $stats['processed'] === 0 && $count("SELECT COUNT(*) FROM jobs WHERE status='pending' AND reservation_token IS NULL") === 1
    && count($transport->sent) === 0, 'stale reservation for an unsent push is released without sending');
$clock->advance(60);
$worker->run(['once' => true]);
$check(count($transport->sent) === 1 && $pdo->query('SELECT status FROM push_deliveries')->fetchColumn() === 'accepted', 'released push job is processed on the next run');

$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('staleproc:event:1'));
$pdo->exec("UPDATE jobs SET status='reserved', reserved_at='2026-12-21 09:00:00', reserved_by='dead', reservation_token='stale-token-2', attempts=1");
$pdo->exec("UPDATE push_deliveries SET status='processing', attempts=1, updated_at='2026-12-21 09:00:00'");
$stats = $worker->run(['once' => true]);
$check($stats['recovered'] === 1 && $stats['uncertain'] === 1 && $pdo->query('SELECT status FROM push_deliveries')->fetchColumn() === 'uncertain'
    && $count("SELECT COUNT(*) FROM failed_jobs WHERE error_code='delivery_uncertain'") === 1 && count($transport->sent) === 0,
    'stale reservation whose push may have been sent becomes uncertain and is never resent');

// worker pauses push jobs while WEB_PUSH_ENABLED=false without consuming attempts
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$transport->results = []; $transport->sent = [];
$notificationService->notify($makeEvent('paused:event:1'));
$pausedWorker = new Worker($queue, $queueSettings, [SendPushNotificationJob::TYPE => new SendPushNotificationJob(
    $deliveriesRepo, $subsRepo, $container->get(\Itams\Contracts\NotificationRepositoryInterface::class), $disabledSettings, $transport, $clock
)], $clock);
$stats = $pausedWorker->run(['once' => true]);
$check($stats['paused'] === 1 && $stats['processed'] === 0 && $count("SELECT COUNT(*) FROM jobs WHERE status='pending' AND attempts=0") === 1 && count($transport->sent) === 0,
    'WEB_PUSH_ENABLED=false pauses push jobs without consuming attempts');

// pruning + housekeeping
$reset(); $resetAll();
$call('POST', '/api/push/subscribe', $makeSubBody($EP1));
$pdo->exec("INSERT INTO notifications (id,to_employee_id,type,category,priority,title,event_key,created_at,updated_at,change_seq) VALUES ('NTF-OLD','EMP-000001','system','information','normal','Old','old.key','2020-01-01 00:00:00','2020-01-01 00:00:00',1)");
$pdo->exec("INSERT INTO push_deliveries (notification_id,subscription_id,status,attempts,created_at,updated_at) VALUES ('NTF-OLD',(SELECT id FROM push_subscriptions),'accepted',1,'2020-01-01 00:00:00','2020-01-01 00:00:00')");
$deleted = $deliveriesRepo->pruneTerminalBefore('2026-12-01 00:00:00');
$check($deleted === 1 && $count('SELECT COUNT(*) FROM push_deliveries') === 0 && $subsRepo->countActiveByEmployee('EMP-000001', '2026-12-21 10:00:00') === 1, 'pruning deletes old terminal deliveries and keeps active subscriptions');

// existing notification API regression (list + mark read)
$reset(); $resetAll();
$notificationService->notify($makeEvent('regression:event:1'));
$call('PUT', '/api/notifications/preferences', ['mutedTypes' => []]);
$list = $call('GET', '/api/notifications');
$firstId = $list[1]['data']['items'][0]['id'] ?? '';
$read = $call('POST', '/api/notifications/' . $firstId . '/read');
$check($list[0] === 200 && $firstId !== '' && $list[1]['data']['items'][0]['title'] === 'New asset assigned'
    && $read[0] === 200 && $pdo->query("SELECT read_at FROM notifications WHERE id='$firstId'")->fetchColumn() !== null,
    'existing notification list + mark-as-read API still work alongside Web Push');

echo PHP_EOL . ($fail === 0 ? 'ALL WEB PUSH CHECKS PASSED' : "$fail CHECK(S) FAILED") . PHP_EOL;
exit($fail === 0 ? 0 : 1);
