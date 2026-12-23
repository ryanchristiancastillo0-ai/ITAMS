<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\PasswordHasherInterface;
use Itams\Contracts\UserRepositoryInterface;
use Itams\Exceptions\ValidationException;

/** Lets a signed-in person change their own password after proving they know the current one. */
final class PasswordService
{
    public const MIN_LENGTH = 8;

    public function __construct(
        private readonly UserRepositoryInterface $users,
        private readonly PasswordHasherInterface $hasher,
        private readonly AuthorizerInterface $auth,
    ) {
    }

    /** Demo accounts have no password, so there is nothing to change for them. */
    public function available(): bool
    {
        return $this->users->passwordHashFor($this->auth->userId()) !== null;
    }

    public function change(string $current, string $new, string $confirm): void
    {
        $id = $this->auth->userId();
        $hash = $this->users->passwordHashFor($id);
        if ($hash === null) {
            throw new ValidationException(['current' => 'This account has no password to change.'], 'Password changes are not available for this account.');
        }
        $errs = [];
        if ($current === '' || !$this->hasher->verify($current, $hash)) {
            $errs['current'] = 'Your current password is incorrect.';
        }
        if (mb_strlen($new) < self::MIN_LENGTH) {
            $errs['new'] = 'Use at least ' . self::MIN_LENGTH . ' characters.';
        } elseif ($new === $current) {
            $errs['new'] = 'Choose a password different from the current one.';
        }
        if ($confirm !== $new) {
            $errs['confirm'] = 'The two passwords don\'t match.';
        }
        if ($errs !== []) {
            throw new ValidationException($errs);
        }
        $this->users->updatePasswordHash($id, $this->hasher->hash($new));
    }
}
