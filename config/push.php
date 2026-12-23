<?php
declare(strict_types=1);

/**
 * Defaults for Web Push (VAPID + browser push services). Real values come from .env through
 * Itams\Push\PushSettings. Private keys never leave the server.
 */
return [
    'enabled' => false,
    'subject' => 'mailto:your-email@example.com',
    'public_key' => '',
    'private_key' => '',
    'ttl' => 3600,
    'max_attempts' => 3,
    'timeout' => 15,
    'icon' => '/assets/images/notification-icon.png',
];
