<?php
declare(strict_types=1);

namespace Itams\Support;

/**
 * Windows PHP builds (Laragon/XAMPP) often ship OpenSSL without OPENSSL_CONF pointing at the bundled
 * openssl.cnf, which makes EC key creation fail. Point it at the bundled config when it exists.
 * On systems where OpenSSL already has a working default this does nothing.
 */
final class OpenSslConfig
{
    public static function ensure(): void
    {
        $path = self::path();
        if ($path !== null) {
            putenv('OPENSSL_CONF=' . $path);
        }
    }

    /** Path to a usable openssl.cnf, or null when the system default works. */
    public static function path(): ?string
    {
        $current = getenv('OPENSSL_CONF');
        if (is_string($current) && $current !== '' && is_file($current)) {
            return $current;
        }
        $binaryDir = dirname(PHP_BINARY);
        $candidates = [
            $binaryDir . '/extras/ssl/openssl.cnf',
            $binaryDir . '/../etc/ssl/openssl.cnf',
            'C:/laragon/etc/ssl/openssl.cnf',
        ];
        foreach ($candidates as $file) {
            if (is_file($file)) {
                return $file;
            }
        }
        return null;
    }
}
