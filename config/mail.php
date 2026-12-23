<?php
declare(strict_types=1);

/**
 * Defaults for transactional email. Real values come from .env through Itams\Mail\MailSettings
 * (single source of truth is .env; this file only holds safe defaults).
 */
return [
    'driver' => 'brevo',
    'enabled' => false,
    'mode' => 'sandbox',
    'api_key' => '',
    'from_address' => '',
    'from_name' => 'ITAMS',
    'test_recipient' => '',
    'connect_timeout' => 5,
    'request_timeout' => 15,
    'app_url' => 'http://localhost:8080',
    'log_retention_days' => 90,
];
