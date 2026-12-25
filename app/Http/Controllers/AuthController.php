<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Auth;
use View;

/**
 * Presentation-only authentication screens. There is no credential store yet, so nothing here
 * authenticates anyone: demo sign-in only selects a demo identity (see Auth).
 */
final class AuthController
{
    private function page(string $view, array $data = []): void
    {
        $login = $view === 'pages/auth/login';
        View::render($view, $data + [
            'title' => 'Sign in',
            'hero' => $login ? 'auth/login-hero.webp' : 'auth/recovery-hero.webp',
            'statement' => $login ? 'Every asset, accounted for.' : null,
        ], 'layouts/auth');
    }

    public function login(): void
    {
        if (Auth::check()) {
            header('Location: ' . Auth::home());
            return;
        }
        $this->page('pages/auth/login', ['error' => null, 'email' => '']);
    }

    public function loginSubmit(): void
    {
        $demo = $_POST['demo_role'] ?? null;
        if (csrf_valid() && demo_mode() && is_string($demo) && Auth::login($demo)) {
            $this->rememberTheme();
            header('Location: ' . Auth::home());
            return;
        }
        $email = is_string($_POST['email'] ?? null) ? trim($_POST['email']) : '';
        $password = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
        $status = 401;
        if (!csrf_valid()) {
            $error = 'Your session expired. Please try again.';
        } else {
            try {
                container()->get(\Itams\Services\AuthService::class)->login($email, $password, $_SERVER['REMOTE_ADDR'] ?? '');
                $this->rememberTheme();
                header('Location: ' . Auth::home());
                return;
            } catch (\Itams\Exceptions\DomainException $e) {
                $error = $e->getMessage();
                $status = $e->status();
            } catch (\Throwable $e) {
                error_log((string) $e);
                $error = 'Sign-in is unavailable right now. Please try again later.';
                $status = 503;
            }
        }
        http_response_code($status);
        $this->page('pages/auth/login', ['error' => $error, 'email' => $email]);
    }

    /** Loads the saved theme into the session once per sign-in so every page can paint it without a database query. Never blocks sign-in. */
    private function rememberTheme(): void
    {
        unset($_SESSION['theme']);
        try {
            $_SESSION['theme'] = container()->get(\Itams\Services\PreferenceService::class)->theme();
            $_SESSION['theme_force'] = true;
        } catch (\Throwable $e) {
            // Preferences unavailable (for example the migration has not run yet): the browser-cached choice or the light default is used.
        }
    }

    /** Ends the demo session. Shared mock business records stay in the browser store. */
    public function logout(): void
    {
        if (csrf_valid()) {
            Auth::logout();
        }
        header('Location: /login');
    }

    public function forgot(): void
    {
        $this->page('pages/auth/forgot', ['title' => 'Forgot password', 'error' => null, 'notice' => null, 'email' => '']);
    }

    public function forgotSubmit(): void
    {
        $email = is_string($_POST['email'] ?? null) ? trim($_POST['email']) : '';
        $error = null;
        $notice = null;
        $status = 200;
        if (!csrf_valid()) {
            $error = 'Your session expired. Please try again.';
        } elseif (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $error = 'Enter a valid email address.';
        } else {
            try {
                $result = container()->get(\Itams\Services\PasswordResetService::class)->request($email, (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
                if ($result === 'failed') {
                    error_log('Password reset email was not accepted by the mail provider for a reset request.');
                    $error = 'We could not send the password reset email right now. Please try again later.';
                    $status = 503;
                } else {
                    // Same message for sent and not-found: it never reveals whether an account exists for this email.
                    $notice = 'If an account exists, check your inbox or spam folder for a password reset link.';
                }
            } catch (\Itams\Exceptions\ThrottledException $e) {
                $error = $e->getMessage();
                $status = 429;
            } catch (\Itams\Exceptions\Mail\MailConfigurationException $e) {
                error_log('Password reset mail is not configured: ' . $e->getMessage());
                $error = 'Password reset email delivery is currently unavailable. Please try again later.';
                $status = 503;
            } catch (\Throwable $e) {
                error_log((string) $e);
                $error = 'We could not process your request right now. Please try again later.';
                $status = 503;
            }
        }
        if ($status !== 200) {
            http_response_code($status);
        }
        $this->page('pages/auth/forgot', ['title' => 'Forgot password', 'error' => $error, 'notice' => $notice, 'email' => $email]);
    }

    public function reset(): void
    {
        $token = is_string($_GET['token'] ?? null) ? trim($_GET['token']) : '';
        $error = null;
        if ($token === '') {
            $error = 'Open the reset link from your email, or request a new one.';
        } elseif (preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
            $error = 'This password reset link is invalid. Please request a new one.';
            $token = '';
        }
        $this->page('pages/auth/reset', ['title' => 'Reset password', 'error' => $error, 'notice' => null, 'done' => false, 'token' => $token]);
    }

    public function resetSubmit(): void
    {
        $token = is_string($_POST['token'] ?? null) ? trim($_POST['token']) : '';
        $pw = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
        $confirm = is_string($_POST['password_confirmation'] ?? null) ? $_POST['password_confirmation'] : '';
        $error = null;
        $notice = null;
        $done = false;
        $status = 200;
        if (!csrf_valid()) {
            $error = 'Your session expired. Please try again.';
        } else {
            try {
                container()->get(\Itams\Services\PasswordResetService::class)->reset($token, $pw, $confirm);
                $done = true;
                $notice = 'Your password has been updated. You can now sign in with your new password.';
            } catch (\Itams\Exceptions\ValidationException $e) {
                $fields = $e->fields();
                $error = (string) ($fields['token'] ?? $fields['password'] ?? $fields['password_confirmation'] ?? $e->getMessage());
                $status = 422;
            } catch (\Throwable $e) {
                error_log((string) $e);
                $error = 'We could not reset your password right now. Please try again later.';
                $status = 503;
            }
        }
        if ($status !== 200) {
            http_response_code($status);
        }
        $this->page('pages/auth/reset', ['title' => 'Reset password', 'error' => $error, 'notice' => $notice, 'done' => $done, 'token' => $done ? '' : $token]);
    }
}
