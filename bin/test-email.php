<?php
declare(strict_types=1);

/**
 * Brevo integration diagnostic (CLI only). Sends ONE test email through the same BrevoMailer + template
 * renderer the worker uses, and prints the sanitised delivery result. Never calls a database recipient.
 *
 *   php bin/test-email.php --to=you@example.com
 *   php bin/test-email.php --to=you@example.com --template=forgot-password
 *
 * The recipient comes from --to or MAIL_TEST_RECIPIENT. In sandbox mode Brevo validates the call and drops
 * the message (X-Sib-Sandbox: drop); in development mode the recipient is always replaced by MAIL_TEST_RECIPIENT.
 * Templates: test (default) or forgot-password (sample reset button UI, no real token).
 */
require dirname(__DIR__) . '/database/bootstrap.php';

use Itams\Mail\BrevoMailer;
use Itams\Mail\EmailMessage;
use Itams\Mail\EmailTemplateService;
use Itams\Mail\MailSettings;

/** @var \Itams\Core\Container $container */
$container = require BASE_PATH . '/app/bootstrap.php';

$to = '';
$template = 'test';
foreach (array_slice($argv, 1) as $arg) {
    if ($arg === '--help' || $arg === '-h') {
        fwrite(STDOUT, "Usage: php bin/test-email.php [--to=you@example.com] [--template=test|forgot-password]\nUses Brevo credentials and mode from .env (MAIL_* / BREVO_API_KEY).\n");
        exit(0);
    }
    if (preg_match('/^--to=(.+)$/', $arg, $m) === 1) {
        $to = trim($m[1]);
    } elseif (preg_match('/^--template=(test|forgot-password)$/', $arg, $m) === 1) {
        $template = $m[1];
    } else {
        fwrite(STDERR, "Unknown option: $arg\n");
        exit(2);
    }
}

try {
    /** @var MailSettings $settings */
    $settings = $container->get(MailSettings::class);
    if ($to === '') {
        $to = $settings->testRecipient;
    }
    if ($settings->mode === 'development') {
        // Development mode always redirects to the configured test recipient.
        $to = $settings->testRecipient;
    }
    if ($to === '') {
        fwrite(STDERR, "No test recipient. Pass --to=you@example.com or set MAIL_TEST_RECIPIENT in .env." . PHP_EOL);
        exit(1);
    }
    /** @var EmailTemplateService $templates */
    $templates = $container->get(EmailTemplateService::class);
    if ($template === 'forgot-password') {
        $sampleUrl = rtrim($settings->appUrl, '/') . '/reset-password?token=' . str_repeat('0', 64);
        $subject = 'Reset your ITAMS password';
        $html = $templates->render('forgot-password', [
            'recipient_name' => 'Test Recipient',
            'recipient_email' => $to,
            'reset_url' => $sampleUrl,
            'expires_minutes' => 60,
            'preheader' => 'Reset your ITAMS password. This sample link expires in 60 minutes.',
        ], $settings->appUrl, $subject, 'Reset your ITAMS password. This sample link expires in 60 minutes.');
    } else {
        $subject = 'ITAMS Brevo test email';
        $html = $templates->render('test', [
            'recipient_name' => 'there',
            'mode' => $settings->mode,
            'sent_at' => gmdate('Y-m-d H:i:s') . ' UTC',
        ], $settings->appUrl, 'Brevo integration test', 'Confirm the Brevo email integration is working.');
    }

    $mailer = new BrevoMailer($settings);
    $result = $mailer->send(new EmailMessage($to, 'Test Recipient', $subject, $html), $settings->mode);

    if ($result->isAccepted()) {
        fwrite(STDOUT, sprintf("Accepted by Brevo (mode=%s, provider_message_id=%s)%s\n", $settings->mode, $result->providerMessageId ?? '-', $settings->mode === 'sandbox' ? ' [sandbox: not delivered]' : ''));
        exit(0);
    }
    fwrite(STDERR, sprintf("Not accepted: outcome=%s code=%s message=%s\n", $result->outcome, $result->errorCode, $result->message));
    exit(1);
} catch (Throwable $e) {
    // Configuration messages are safe (no credentials); anything else prints its class only.
    fwrite(STDERR, 'Test email failed: ' . get_class($e) . ': ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
