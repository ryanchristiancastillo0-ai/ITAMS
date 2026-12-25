<?php
declare(strict_types=1);

namespace Itams\Mail;

use Itams\Exceptions\Mail\MailConfigurationException;
use Throwable;

/**
 * Renders allowlisted PHP email templates inside the shared layout. Template names are never taken from user input
 * as paths: the allowlist maps a logical name to a fixed file under app/Views/emails/.
 */
final class EmailTemplateService
{
    /** name => file in app/Views/emails */
    private const TEMPLATES = [
        'test' => 'test.php',
        'forgot-password' => 'forgot-password.php',
        'password-reset-code' => 'password-reset-code.php',
    ];

    public function supports(string $template): bool
    {
        return isset(self::TEMPLATES[$template]);
    }

    /**
     * @param array<string,mixed> $data template variables; templates escape every value they print
     */
    public function render(string $template, array $data, string $appUrl, string $title = '', string $preheader = ''): string
    {
        if (!isset(self::TEMPLATES[$template])) {
            throw new MailConfigurationException('Unknown email template.');
        }
        if (!function_exists('e')) {
            require_once BASE_PATH . '/app/Core/helpers.php';
        }
        $content = $this->capture(BASE_PATH . '/app/Views/emails/' . self::TEMPLATES[$template], [
            'data' => $data,
            'appUrl' => $appUrl,
            'title' => $title,
        ]);
        return $this->capture(BASE_PATH . '/app/Views/emails/layout.php', [
            'content' => $content,
            'appUrl' => $appUrl,
            'title' => $title !== '' ? $title : 'ITAMS notification',
            'preheader' => $preheader,
        ]);
    }

    /** @param array<string,mixed> $vars */
    private function capture(string $file, array $vars): string
    {
        ob_start();
        try {
            (static function (string $__file, array $__vars): void {
                extract($__vars, EXTR_SKIP);
                require $__file;
            })($file, $vars);
            return (string) ob_get_clean();
        } catch (Throwable $e) {
            if (ob_get_level() > 0) {
                ob_end_clean();
            }
            throw $e;
        }
    }
}
