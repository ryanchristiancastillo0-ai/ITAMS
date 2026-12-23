<?php
declare(strict_types=1);

/**
 * Generate a VAPID (P-256) key pair for Web Push and store it in .env (CLI only).
 *
 *   php bin/generate-vapid-keys.php
 *
 * Refuses to overwrite existing VAPID keys unless --force is passed (changing keys can require browsers to resubscribe).
 * The private key is written to .env only and is never printed to the terminal or logs.
 */
require dirname(__DIR__) . '/database/bootstrap.php';

use Itams\Database\Env;
use Itams\Support\OpenSslConfig;

if (in_array('--help', $argv, true) || in_array('-h', $argv, true)) {
    fwrite(STDOUT, "Usage: php bin/generate-vapid-keys.php [--force]\nGenerates VAPID keys once and saves them to .env (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY).\n");
    exit(0);
}
$force = in_array('--force', $argv, true);
$envFile = BASE_PATH . '/.env';

try {
    if (!is_file($envFile)) {
        throw new RuntimeException('Missing .env. Copy .env.example to .env first.');
    }
    $env = Env::load($envFile);
    $existingPublic = trim((string) $env->get('VAPID_PUBLIC_KEY', ''));
    $existingPrivate = trim((string) $env->get('VAPID_PRIVATE_KEY', ''));
    if (!$force && ($existingPublic !== '' || $existingPrivate !== '')) {
        fwrite(STDERR, "VAPID keys already exist in .env and were NOT overwritten. Use --force only if you intend to rotate them (browsers may need to resubscribe).\n");
        exit(1);
    }
    $keys = \Itams\Push\VapidKeys::generate();
    $public = (string) ($keys['publicKey'] ?? '');
    $private = (string) ($keys['privateKey'] ?? '');
    if ($public === '' || $private === '') {
        throw new RuntimeException('Key generation returned no keys.');
    }

    $lines = preg_split('/\r?\n/', (string) file_get_contents($envFile)) ?: [];
    $set = static function (array &$lines, string $key, string $value): bool {
        foreach ($lines as $i => $line) {
            if (preg_match('/^\s*' . preg_quote($key, '/') . '\s*=/', $line) === 1) {
                $lines[$i] = $key . '=' . $value;
                return true;
            }
        }
        return false;
    };
    if (!$set($lines, 'VAPID_PUBLIC_KEY', $public)) {
        $lines[] = 'VAPID_PUBLIC_KEY=' . $public;
    }
    if (!$set($lines, 'VAPID_PRIVATE_KEY', $private)) {
        $lines[] = 'VAPID_PRIVATE_KEY=' . $private;
    }
    if (!$set($lines, 'VAPID_SUBJECT', (string) ($env->get('VAPID_SUBJECT', '') ?: 'mailto:admin@example.com'))) {
        $lines[] = 'VAPID_SUBJECT=mailto:admin@example.com';
    }
    if (!$set($lines, 'WEB_PUSH_ENABLED', (string) ($env->get('WEB_PUSH_ENABLED', '') ?: 'false'))) {
        $lines[] = 'WEB_PUSH_ENABLED=false';
    }
    if (!is_writable($envFile)) {
        throw new RuntimeException('.env is not writable.');
    }
    file_put_contents($envFile, implode("\n", $lines) . "\n", LOCK_EX);
    fwrite(STDOUT, "VAPID keys generated and saved to .env (private key not displayed).\n");
    fwrite(STDOUT, 'VAPID_PUBLIC_KEY=' . $public . PHP_EOL);
    fwrite(STDOUT, "Set WEB_PUSH_ENABLED=true in .env and run php bin/worker.php to start delivering push notifications.\n");
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, 'VAPID key generation failed: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
