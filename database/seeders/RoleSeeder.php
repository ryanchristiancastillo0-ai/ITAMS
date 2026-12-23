<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

use Itams\Database\Contracts\SeederInterface;
use Itams\Database\Contracts\TableWriterInterface;

/**
 * Roles and their capabilities come from config/roles.php and config/permissions.php, the single source of truth the
 * PHP guards already use, so the database can never drift from the code. Both arrays are injected.
 */
final class RoleSeeder implements SeederInterface
{
    /**
     * @param array<string,array<string,mixed>> $roles       config/roles.php
     * @param array<string,list<string>>        $permissions config/permissions.php (capability => role ids)
     */
    public function __construct(private readonly array $roles, private readonly array $permissions, private readonly TableWriterInterface $writer)
    {
    }

    public function name(): string
    {
        return 'RoleSeeder';
    }

    public function run(): array
    {
        $this->writer->truncate('role_permissions');
        $this->writer->truncate('roles');
        $roleRows = [];
        foreach ($this->roles as $id => $role) {
            $roleRows[] = ['id' => $id, 'label' => $role['label'], 'portal_prefix' => $role['prefix']];
        }
        $permRows = [];
        foreach ($this->permissions as $capability => $holders) {
            foreach ($holders as $roleId) {
                $permRows[] = ['role_id' => $roleId, 'capability' => $capability];
            }
        }
        return ['roles' => $this->writer->insert('roles', $roleRows), 'role_permissions' => $this->writer->insert('role_permissions', $permRows)];
    }
}
