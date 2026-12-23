<?php
declare(strict_types=1);

namespace Itams\Security;

use Itams\Contracts\AuthorizerInterface;
use Itams\Exceptions\ForbiddenException;

/** Authorizer backed by the session user and config/permissions.php (through the existing Auth class). */
final class SessionAuthorizer implements AuthorizerInterface
{
    public function isAuthenticated(): bool
    {
        return \Auth::check();
    }

    public function can(string $capability): bool
    {
        return \Auth::check() && \Auth::can($capability);
    }

    public function authorize(string $capability): void
    {
        if (!$this->can($capability)) {
            throw new ForbiddenException();
        }
    }

    public function userId(): string
    {
        return (string) (\Auth::user()['id'] ?? '');
    }

    public function userName(): string
    {
        return (string) (\Auth::user()['name'] ?? '');
    }

    public function roleId(): string
    {
        return (string) (\Auth::role() ?? '');
    }

    public function roleLabel(): string
    {
        return \Auth::roleLabel();
    }

    public function portalPrefix(): string
    {
        return \Auth::prefix();
    }
}
