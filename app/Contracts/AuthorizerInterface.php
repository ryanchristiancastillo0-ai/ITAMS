<?php
declare(strict_types=1);

namespace Itams\Contracts;

use Itams\Exceptions\ForbiddenException;

/** "Who is signed in and what may they do?" Services call this; they never read the session or config themselves. */
interface AuthorizerInterface
{
    public function isAuthenticated(): bool;

    public function can(string $capability): bool;

    /** @throws ForbiddenException */
    public function authorize(string $capability): void;

    /** Signed-in employee id, used for ownership checks (an employee may only touch their own records). */
    public function userId(): string;

    public function userName(): string;

    public function roleId(): string;

    public function roleLabel(): string;

    /** URL segment of the signed-in portal, e.g. "it-staff". */
    public function portalPrefix(): string;
}
