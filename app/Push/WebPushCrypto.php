<?php
declare(strict_types=1);

namespace Itams\Push;

use ErrorException;
use Itams\Support\OpenSslConfig;

/**
 * Standards-compliant Web Push cryptography using only native PHP OpenSSL/hash functions:
 *  - RFC 8292 VAPID JWT (ES256) signing
 *  - RFC 8291 / RFC 8188 aes128gcm payload encryption (P-256 ECDH + HKDF-SHA256 + AES-128-GCM)
 * No custom cryptographic algorithms are invented: primitives come from OpenSSL and PHP's hash_hmac/hash_hkdf.
 */
final class WebPushCrypto
{
    private const RECORD_SIZE = 4096;
    private const HKDF_INFO_PREFIX = "WebPush: info\x00";
    private const CEK_INFO = "Content-Encoding: aes128gcm\x00";
    private const NONCE_INFO = "Content-Encoding: nonce\x00";
    private const P256_SPKI_ALGORITHM = "\x30\x13\x06\x07\x2a\x86\x48\xce\x3d\x02\x01\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07";
    private const P256_OID_DER = "\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07";

    public static function base64UrlEncode(string $binary): string
    {
        return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
    }

    public static function base64UrlDecode(string $value): ?string
    {
        if ($value === '' || preg_match('/^[A-Za-z0-9_\-]+$/', $value) !== 1) {
            return null;
        }
        $padded = strtr($value, '-_', '+/');
        $remainder = strlen($padded) % 4;
        if ($remainder === 1) {
            return null;
        }
        if ($remainder > 0) {
            $padded .= str_repeat('=', 4 - $remainder);
        }
        $decoded = base64_decode($padded, true);
        return $decoded === false ? null : $decoded;
    }

    /** Browser subscription public key (p256dh): uncompressed P-256 point, 65 bytes, base64url. */
    public static function isValidPublicKey(string $key): bool
    {
        $raw = self::base64UrlDecode($key);
        return $raw !== null && strlen($raw) === 65 && $raw[0] === "\x04";
    }

    /** Browser auth secret: 16 random bytes, base64url. */
    public static function isValidAuthSecret(string $secret): bool
    {
        $raw = self::base64UrlDecode($secret);
        return $raw !== null && strlen($raw) === 16;
    }

    /** VAPID public key: uncompressed P-256 point (65 bytes), base64url. */
    public static function isValidVapidPublicKey(string $key): bool
    {
        return self::isValidPublicKey($key);
    }

    /** VAPID private key: 32-byte P-256 scalar, base64url. */
    public static function isValidVapidPrivateKey(string $key): bool
    {
        $raw = self::base64UrlDecode($key);
        return $raw !== null && strlen($raw) === 32;
    }

    /**
     * RFC 8291 / RFC 8188 aes128gcm encryption of one payload record.
     * @return string request body: salt(16) || rs(4) || idlen(1) || as_public(65) || ciphertext || tag(16)
     * @throws ErrorException when the subscription keys or OpenSSL operations fail
     */
    public static function encryptAes128Gcm(string $plaintext, string $uaPublicKeyB64, string $authSecretB64): string
    {
        $uaPublic = self::base64UrlDecode($uaPublicKeyB64);
        $authSecret = self::base64UrlDecode($authSecretB64);
        if ($uaPublic === null || strlen($uaPublic) !== 65 || $uaPublic[0] !== "\x04") {
            throw new ErrorException('Invalid browser public key.');
        }
        if ($authSecret === null || strlen($authSecret) !== 16) {
            throw new ErrorException('Invalid browser auth secret.');
        }
        if (strlen($plaintext) + 1 + 16 > self::RECORD_SIZE) {
            throw new ErrorException('Payload is too large for a single aes128gcm record.');
        }

        [$asPublic, $asPrivate] = self::generateEphemeralKeyPair();
        $browserKey = openssl_pkey_get_public(self::publicKeyPemFromPoint($uaPublic));
        if ($browserKey === false) {
            throw new ErrorException('Could not load the browser public key.');
        }
        $sharedSecret = openssl_pkey_derive($browserKey, $asPrivate, 32);
        if ($sharedSecret === false || strlen($sharedSecret) !== 32) {
            throw new ErrorException('ECDH key agreement failed.');
        }

        // RFC 8291 §3.3: IKM = HKDF(salt=auth_secret, IKM=ecdh_secret, info="WebPush: info\0" || ua_public || as_public, 32)
        $keyInfo = self::HKDF_INFO_PREFIX . $uaPublic . $asPublic;
        $ikm = hash_hkdf('sha256', $sharedSecret, 32, $keyInfo, $authSecret);

        // RFC 8188 §2.2/2.3: content encryption key and nonce derived from IKM and the per-message salt.
        $salt = random_bytes(16);
        $cek = hash_hkdf('sha256', $ikm, 16, self::CEK_INFO, $salt);
        $nonce = hash_hkdf('sha256', $ikm, 12, self::NONCE_INFO, $salt);

        // Last-record padding delimiter 0x02 (RFC 8188 §2).
        $record = $plaintext . "\x02";
        $tag = '';
        $ciphertext = openssl_encrypt($record, 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
        if ($ciphertext === false || strlen($tag) !== 16) {
            throw new ErrorException('Payload encryption failed.');
        }

        return $salt . pack('N', self::RECORD_SIZE) . chr(strlen($asPublic)) . $asPublic . $ciphertext . $tag;
    }

    /**
     * RFC 8292 VAPID Authorization header for aes128gcm deliveries:
     * Authorization: vapid t=<ES256 JWT>, k=<base64url(VAPID public key)>
     * @throws ErrorException
     */
    public static function vapidAuthorization(string $endpoint, string $subject, string $publicKeyB64, string $privateKeyB64): string
    {
        $publicKey = self::base64UrlDecode($publicKeyB64);
        $privateKey = self::base64UrlDecode($privateKeyB64);
        if ($publicKey === null || strlen($publicKey) !== 65 || $publicKey[0] !== "\x04" || $privateKey === null || strlen($privateKey) !== 32) {
            throw new ErrorException('Invalid VAPID key pair.');
        }
        $parts = parse_url($endpoint);
        if (!is_array($parts) || ($parts['scheme'] ?? '') !== 'https' || empty($parts['host'])) {
            throw new ErrorException('Invalid push endpoint audience.');
        }
        $audience = 'https://' . strtolower((string) $parts['host']);
        $header = self::base64UrlEncode(json_encode(['typ' => 'JWT', 'alg' => 'ES256'], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
        $payload = self::base64UrlEncode(json_encode([
            'aud' => $audience,
            'exp' => time() + 43200, // 12 hours (RFC 8292 allows at most 24 hours)
            'sub' => $subject,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
        $signingInput = $header . '.' . $payload;

        $key = openssl_pkey_get_private(self::privateKeyPemFromRaw($privateKey, $publicKey));
        if ($key === false) {
            throw new ErrorException('Invalid VAPID private key.');
        }
        if (!openssl_sign($signingInput, $derSignature, $key, OPENSSL_ALGO_SHA256)) {
            throw new ErrorException('VAPID JWT signing failed.');
        }
        $jwt = $signingInput . '.' . self::base64UrlEncode(self::derSignatureToRaw($derSignature));
        return 'vapid t=' . $jwt . ', k=' . self::base64UrlEncode($publicKey);
    }

    /** @return array{0: string, 1: \OpenSSLAsymmetricKey} unencoded 65-byte public point + OpenSSL private key */
    private static function generateEphemeralKeyPair(): array
    {
        $args = ['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1'];
        $config = OpenSslConfig::path();
        if ($config !== null) {
            $args['config'] = $config;
        }
        $key = openssl_pkey_new($args);
        if ($key === false) {
            throw new ErrorException('Could not create an ephemeral P-256 key.');
        }
        $details = openssl_pkey_get_details($key);
        $ec = is_array($details) ? ($details['ec'] ?? null) : null;
        if (!is_array($ec) || !isset($ec['x'], $ec['y'])) {
            throw new ErrorException('OpenSSL returned no P-256 key material.');
        }
        $x = str_pad((string) $ec['x'], 32, "\0", STR_PAD_LEFT);
        $y = str_pad((string) $ec['y'], 32, "\0", STR_PAD_LEFT);
        return ["\x04" . $x . $y, $key];
    }

    private static function publicKeyPemFromPoint(string $point65): string
    {
        $der = self::der(0x30, self::P256_SPKI_ALGORITHM . self::der(0x03, "\x00" . $point65));
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    private static function privateKeyPemFromRaw(string $private32, string $public65): string
    {
        // SEC1 ECPrivateKey: version, privateKey, [0] parameters (prime256v1), [1] publicKey.
        $parameters = "\xA0" . self::derLength(strlen(self::P256_OID_DER)) . self::P256_OID_DER;
        $publicKey = "\xA1" . self::derLength(strlen("\x00" . $public65) + 2) . self::der(0x03, "\x00" . $public65);
        $inner = self::der(0x02, "\x01") . self::der(0x04, $private32) . $parameters . $publicKey;
        $der = self::der(0x30, $inner);
        return "-----BEGIN EC PRIVATE KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END EC PRIVATE KEY-----\n";
    }

    private static function der(int $tag, string $content): string
    {
        return chr($tag) . self::derLength(strlen($content)) . $content;
    }

    private static function derLength(int $length): string
    {
        if ($length < 0x80) {
            return chr($length);
        }
        $bytes = ltrim(pack('N', $length), "\0");
        return chr(0x80 | strlen($bytes)) . $bytes;
    }

    /** Converts an OpenSSL DER ECDSA signature into the fixed 64-byte R||S form required by ES256 JWT. */
    private static function derSignatureToRaw(string $der): string
    {
        $offset = 0;
        $seq = self::readTlv($der, $offset);
        if ($seq === null || $seq[0] !== 0x30) {
            throw new ErrorException('Unexpected signature encoding.');
        }
        $innerOffset = 0;
        $r = self::readTlv($seq[1], $innerOffset);
        $s = self::readTlv($seq[1], $innerOffset);
        if ($r === null || $s === null || $r[0] !== 0x02 || $s[0] !== 0x02) {
            throw new ErrorException('Unexpected signature encoding.');
        }
        $rBytes = ltrim($r[1], "\0");
        $sBytes = ltrim($s[1], "\0");
        if (strlen($rBytes) > 32 || strlen($sBytes) > 32) {
            throw new ErrorException('Unexpected signature size.');
        }
        return str_pad($rBytes, 32, "\0", STR_PAD_LEFT) . str_pad($sBytes, 32, "\0", STR_PAD_LEFT);
    }

    /** @return array{0:int,1:string}|null */
    private static function readTlv(string $der, int &$offset): ?array
    {
        $length = strlen($der);
        if ($offset + 2 > $length) {
            return null;
        }
        $tag = ord($der[$offset++]);
        $size = ord($der[$offset++]);
        if (($size & 0x80) !== 0) {
            $byteCount = $size & 0x7f;
            if ($byteCount === 0 || $byteCount > 4 || $offset + $byteCount > $length) {
                return null;
            }
            $size = 0;
            for ($i = 0; $i < $byteCount; $i++) {
                $size = ($size << 8) | ord($der[$offset++]);
            }
        }
        if ($offset + $size > $length) {
            return null;
        }
        $value = substr($der, $offset, $size);
        $offset += $size;
        return [$tag, $value];
    }
}
