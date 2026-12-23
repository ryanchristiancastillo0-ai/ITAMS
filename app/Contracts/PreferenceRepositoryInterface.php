<?php
declare(strict_types=1);

namespace Itams\Contracts;

interface PreferenceRepositoryInterface
{
    /** The saved theme (light|dark|system), or null when the person never chose one. */
    public function theme(string $employeeId): ?string;

    public function saveTheme(string $employeeId, string $theme, string $at): void;
}
