<?php
declare(strict_types=1);

namespace Itams\Push;

use Itams\Exceptions\Push\PushConfigurationException;
use Itams\Support\OpenSslConfig;

/**
 * Generates a P-256 VAPID key pair with native PHP OpenSSL only (no Composer, no third-party library).
 * Returned keys are base64url: public = 65-byte uncompressed point (0x04 || X || Y), private = 32-byte scalar.
 */
final class VapidKeys
{
    /** @return array{publicKey:string,privateKey:string} */
    public static function generate(): array
    {
        if (!function_exists('openssl_pkey_new')) {
            throw new PushConfigurationException('PHP OpenSSL extension is required to generate VAPID keys.');
        }
        OpenSslConfig::ensure();
        $args = ['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1'];
        $config = OpenSslConfig::path();
        if ($config !== null) {
            $args['config'] = $config;
        }
        $key = openssl_pkey_new($args);
        if ($key === false) {
            throw new PushConfigurationException('Could not generate a P-256 key pair with OpenSSL.');
        }
        $details = openssl_pkey_get_details($key);
        $ec = is_array($details) ? ($details['ec'] ?? null) : null;
        if (!is_array($ec) || !isset($ec['x'], $ec['y'], $ec['d'])) {
            throw new PushConfigurationException('OpenSSL did not return P-256 key material.');
        }
        $x = str_pad((string) $ec['x'], 32, "\0", STR_PAD_LEFT);
        $y = str_pad((string) $ec['y'], 32, "\0", STR_PAD_LEFT);
        $d = str_pad((string) $ec['d'], 32, "\0", STR_PAD_LEFT);
        $pair = [
            'publicKey' => WebPushCrypto::base64UrlEncode("\x04" . $x . $y),
            'privateKey' => WebPushCrypto::base64UrlEncode($d),
        ];
        if (!WebPushCrypto::isValidVapidPublicKey($pair['publicKey']) || !WebPushCrypto::isValidVapidPrivateKey($pair['privateKey'])) {
            throw new PushConfigurationException('The generated VAPID key pair failed validation.');
        }
        return $pair;
    }
}
