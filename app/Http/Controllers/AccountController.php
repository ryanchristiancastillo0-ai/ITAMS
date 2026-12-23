<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Contracts\AuthorizerInterface;
use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use Itams\Services\PasswordResetService;
use Itams\Services\PasswordService;
use Itams\Services\PreferenceService;

/** The signed-in person: who they are, their interface preferences and their password. Nothing here accepts a user id. */
final class AccountController
{
    public function __construct(
        private readonly AuthorizerInterface $auth,
        private readonly PreferenceService $preferences,
        private readonly PasswordService $passwords,
        private readonly PasswordResetService $passwordResets,
        private readonly JsonResponder $json,
    ) {
    }

    public function me(Request $r): Response
    {
        return $this->json->ok(['id' => $this->auth->userId(), 'name' => $this->auth->userName(), 'role' => $this->auth->roleId(), 'roleLabel' => $this->auth->roleLabel()]);
    }

    public function preferences(Request $r): Response
    {
        return $this->json->ok($this->preferences->get());
    }

    public function savePreferences(Request $r): Response
    {
        return $this->json->ok($this->preferences->update($r->body));
    }

    /** Whether this account has a password the person can change (demo accounts do not). */
    public function security(Request $r): Response
    {
        return $this->json->ok(['canChangePassword' => $this->passwords->available(), 'minLength' => PasswordService::MIN_LENGTH]);
    }

    public function changePassword(Request $r): Response
    {
        $str = static fn (mixed $v): string => is_string($v) ? $v : '';
        $this->passwords->change($str($r->input('current')), $str($r->input('new')), $str($r->input('confirm')));
        return $this->json->ok(['changed' => true]);
    }

    /** Sends a password-reset code to the signed-in user's email (no email input; session user only). */
    public function forgotPasswordCode(Request $r): Response
    {
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
        $result = $this->passwordResets->requestCodeForUser($this->auth->userId(), $ip);
        return $this->json->ok($result);
    }

    /** Verifies a reset code and sets a new password for the signed-in user. */
    public function resetPasswordCode(Request $r): Response
    {
        $str = static fn (mixed $v): string => is_string($v) ? $v : '';
        $this->passwordResets->resetWithCode(
            $this->auth->userId(),
            $str($r->input('code')),
            $str($r->input('password')),
            $str($r->input('password_confirmation')),
        );
        return $this->json->ok(['changed' => true]);
    }
}
