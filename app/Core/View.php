<?php
declare(strict_types=1);

final class View
{
    /** Render a page view inside the application layout. @param array<string,mixed> $data */
    public static function render(string $view, array $data = [], string $layout = 'layouts/app'): void
    {
        $data += ['title' => 'ITAMS', 'crumbs' => []];
        $content = self::capture($view, $data);
        echo self::capture($layout, $data + ['content' => $content]);
    }

    /** Render a reusable component partial. @param array<string,mixed> $data */
    public static function component(string $name, array $data = []): void
    {
        echo self::capture('components/' . $name, $data);
    }

    /** @param array<string,mixed> $data */
    private static function capture(string $view, array $data): string
    {
        $file = BASE_PATH . '/app/Views/' . $view . '.php';
        if (!is_file($file)) {
            throw new RuntimeException('View not found: ' . $view);
        }
        extract($data, EXTR_SKIP);
        ob_start();
        require $file;
        return (string) ob_get_clean();
    }
}
