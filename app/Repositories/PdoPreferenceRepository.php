<?php
declare(strict_types=1);

namespace Itams\Repositories;

use Itams\Contracts\PreferenceRepositoryInterface;

final class PdoPreferenceRepository extends PdoRepository implements PreferenceRepositoryInterface
{
    public function theme(string $employeeId): ?string
    {
        $v = $this->scalar('SELECT theme FROM user_preferences WHERE employee_id = ?', [$employeeId]);
        return is_string($v) ? $v : null;
    }

    public function saveTheme(string $employeeId, string $theme, string $at): void
    {
        // Portable upsert (plain UPDATE, then INSERT when the person has no row yet).
        if ($this->run('UPDATE user_preferences SET theme = ?, updated_at = ? WHERE employee_id = ?', [$theme, $at, $employeeId]) === 0 && $this->theme($employeeId) === null) {
            $this->run('INSERT INTO user_preferences (employee_id, theme, updated_at) VALUES (?, ?, ?)', [$employeeId, $theme, $at]);
        }
    }
}
