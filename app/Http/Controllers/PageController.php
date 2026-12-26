<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Auth;
use PortalGuard;
use View;

final class PageController
{
    /**
     * A page rendered client-side by public/assets/js/pages/<page>.js against the demo store.
     * The guard checks sign-in, portal and capability (demo guardrail; the backend must enforce the same).
     */
    public function app(string $path, array $params = []): void
    {
        if (!PortalGuard::allow($params)) {
            return;
        }
        $heading = $params['heading'] ?? 'Page';
        $view = $params['view'] ?? null;
        // The view comes only from the trusted registry in config/pages.php, never from the URL. A page without a valid,
        // existing view is a server error; it is never replaced by a different page.
        if (!is_string($view) || !preg_match('#^pages/[a-z0-9-]+(/[a-z0-9-]+)*$#', $view) || !is_file(BASE_PATH . '/app/Views/' . $view . '.php')) {
            error_log('Page view is missing or invalid for module ' . ($params['page'] ?? '?') . ': ' . var_export($view, true));
            http_response_code(500);
            View::render('pages/errors/500', ['title' => 'Something went wrong', 'home' => Auth::home()]);
            return;
        }
        // `page` (the JavaScript module name) tells layouts/app to wrap the view in the page root that main.js mounts into.
        View::render($view, [
            'title' => $heading,
            'page' => $params['page'],
            'heading' => $heading,
            'trail' => $params['trail'] ?? '',
            'args' => $params['args'] ?? [],
        ]);
    }

    /**
     * Old role-less URLs (/inventory/assets, /dashboard, /my/assets …) keep working: signed-in users are sent to the same
     * page in their own portal, signed-out users to the login page. Query strings are preserved.
     */
    public function legacy(string $path, array $params = []): void
    {
        if (!Auth::check()) {
            header('Location: /login');
            return;
        }
        $target = $params['to'] ?? null;
        if ($target === null) {
            $dest = $params['rel'] ?? '/dashboard';
            $cap = $params['cap'] ?? null;
            if ($cap !== null && !Auth::can((string) $cap)) {
                http_response_code(403);
                View::render('pages/errors/403', ['title' => 'Access denied', 'home' => Auth::home()]);
                return;
            }
            $dest = $dest === '/dashboard' ? '/dashboard' : $dest;
            // Substitute {x} placeholders captured from the old URL.
            foreach ($params['args'] ?? [] as $k => $v) {
                $dest = str_replace('{' . $k . '}', rawurlencode((string) $v), $dest);
            }
            $target = '/' . Auth::prefix() . $dest;
        }
        $qs = $_SERVER['QUERY_STRING'] ?? '';
        header('Location: ' . $target . ($qs !== '' ? '?' . $qs : ''), true, 302);
    }

    public function home(): void
    {
        header('Location: ' . (Auth::check() ? Auth::home() : '/login'));
    }

    /** Lightweight deployment fingerprint polled by the PWA client to detect asset-only updates. */
    public function appVersion(string $path = '', array $params = []): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(['version' => asset_build_version()], JSON_UNESCAPED_SLASHES);
    }
}
