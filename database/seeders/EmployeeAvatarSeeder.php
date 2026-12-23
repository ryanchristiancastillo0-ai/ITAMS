<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

use Itams\Database\Contracts\SeederInterface;
use Itams\Database\Env;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Supplemental demo seeder: assigns realistic dummy profile pictures to ELIGIBLE seeded employees.
 * Rules: only seeded demonstration records (id + e-mail match database/seeders/data/employees.json), only roles
 * it_staff and employee, NEVER administrators, never overwrites an existing avatar, never creates users/employees.
 * Assignment is deterministic by sorted seeded employee id, so re-running changes nothing. Refuses production.
 */
final class EmployeeAvatarSeeder implements SeederInterface
{
    /** Dummy avatar pool (development/demo placeholders only; stored as plain URL strings, never downloaded here). */
    private const POOL = [
        'https://randomuser.me/api/portraits/men/32.jpg',
        'https://randomuser.me/api/portraits/women/44.jpg',
        'https://randomuser.me/api/portraits/men/11.jpg',
        'https://randomuser.me/api/portraits/women/12.jpg',
        'https://randomuser.me/api/portraits/men/12.jpg',
        'https://randomuser.me/api/portraits/women/23.jpg',
        'https://randomuser.me/api/portraits/men/22.jpg',
        'https://randomuser.me/api/portraits/women/26.jpg',
        'https://randomuser.me/api/portraits/men/36.jpg',
        'https://randomuser.me/api/portraits/women/47.jpg',
        'https://randomuser.me/api/portraits/men/46.jpg',
        'https://randomuser.me/api/portraits/women/68.jpg',
        'https://randomuser.me/api/portraits/men/52.jpg',
        'https://randomuser.me/api/portraits/women/79.jpg',
        'https://randomuser.me/api/portraits/men/75.jpg',
        'https://randomuser.me/api/portraits/women/17.jpg',
        'https://randomuser.me/api/portraits/men/1.jpg',
        'https://randomuser.me/api/portraits/women/31.jpg',
        'https://randomuser.me/api/portraits/men/7.jpg',
        'https://randomuser.me/api/portraits/women/32.jpg',
        'https://randomuser.me/api/portraits/men/17.jpg',
        'https://randomuser.me/api/portraits/women/57.jpg',
        'https://randomuser.me/api/portraits/men/29.jpg',
        'https://randomuser.me/api/portraits/women/65.jpg',
        'https://randomuser.me/api/portraits/men/41.jpg',
        'https://randomuser.me/api/portraits/women/90.jpg',
        'https://randomuser.me/api/portraits/men/59.jpg',
        'https://randomuser.me/api/portraits/women/21.jpg',
        'https://randomuser.me/api/portraits/men/64.jpg',
        'https://randomuser.me/api/portraits/women/1.jpg',
        'https://randomuser.me/api/portraits/men/86.jpg',
        'https://randomuser.me/api/portraits/women/5.jpg',
        'https://randomuser.me/api/portraits/men/3.jpg',
        'https://randomuser.me/api/portraits/women/10.jpg',
        'https://randomuser.me/api/portraits/men/19.jpg',
        'https://randomuser.me/api/portraits/women/20.jpg',
        'https://randomuser.me/api/portraits/men/48.jpg',
        'https://randomuser.me/api/portraits/women/30.jpg',
        'https://randomuser.me/api/portraits/men/57.jpg',
        'https://randomuser.me/api/portraits/women/40.jpg',
    ];

    public function __construct(private readonly PDO $pdo, private readonly ?Env $env = null)
    {
    }

    public function name(): string
    {
        return 'EmployeeAvatarSeeder';
    }

    /** @return array{employee_avatars:int} */
    public function run(): array
    {
        $appEnv = $this->env?->get('APP_ENV', 'production') ?? (getenv('APP_ENV') ?: 'production');
        if ($appEnv === 'production') {
            throw new RuntimeException('Refusing to assign demo avatars while APP_ENV=production.');
        }

        $seedFile = BASE_PATH . '/database/seeders/data/employees.json';
        $seedRows = json_decode((string) file_get_contents($seedFile), true, 512, JSON_THROW_ON_ERROR);
        $seedIds = [];
        $seedEmails = [];
        foreach ($seedRows as $row) {
            if (is_array($row) && isset($row['id'], $row['email'])) {
                $seedIds[] = (string) $row['id'];
                $seedEmails[(string) $row['id']] = strtolower(trim((string) $row['email']));
            }
        }
        sort($seedIds, SORT_STRING);
        $order = array_flip($seedIds);

        $users = (int) $this->pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
        $employees = $this->pdo->query(
            'SELECT e.id, e.email, e.avatar_url, u.role_id
             FROM employees e LEFT JOIN users u ON u.employee_id = e.id
             ORDER BY e.id'
        )->fetchAll(PDO::FETCH_ASSOC);
        $employeesDiscovered = count($employees);

        $eligible = 0;
        $adminsSkipped = 0;
        $preserved = 0;
        $assigned = 0;
        $skipped = 0;
        $errors = 0;
        $update = $this->pdo->prepare("UPDATE employees SET avatar_url = ? WHERE id = ? AND (avatar_url IS NULL OR TRIM(avatar_url) = '')");

        foreach ($employees as $row) {
            $id = (string) $row['id'];
            $role = $row['role_id'] !== null ? (string) $row['role_id'] : null;
            if ($role === 'admin') {
                $adminsSkipped++;
                continue;
            }
            $isDemoRecord = isset($order[$id], $seedEmails[$id]) && strtolower(trim((string) $row['email'])) === $seedEmails[$id];
            if (!$isDemoRecord || !in_array($role, ['it_staff', 'employee'], true)) {
                $skipped++;
                continue;
            }
            $eligible++;
            $existing = trim((string) ($row['avatar_url'] ?? ''));
            if ($existing !== '') {
                $preserved++;
                continue;
            }
            $url = self::POOL[$order[$id]] ?? null;
            if ($url === null) {
                $skipped++;
                continue;
            }
            try {
                $update->execute([$url, $id]);
                if ($update->rowCount() === 1) {
                    $assigned++;
                } else {
                    // Another process filled it in the meantime; re-read to classify honestly.
                    $check = $this->pdo->prepare('SELECT avatar_url FROM employees WHERE id = ?');
                    $check->execute([$id]);
                    if (trim((string) $check->fetchColumn()) !== '') {
                        $preserved++;
                    } else {
                        $skipped++;
                    }
                }
            } catch (Throwable $e) {
                $errors++;
            }
        }

        $lines = [
            'EmployeeAvatarSeeder summary:',
            '  Users discovered: ' . $users,
            '  Employees discovered: ' . $employeesDiscovered,
            '  Eligible dummy records: ' . $eligible,
            '  Administrators skipped: ' . $adminsSkipped,
            '  Existing avatars preserved: ' . $preserved,
            '  New avatars assigned: ' . $assigned,
            '  Records skipped: ' . $skipped,
            '  Errors encountered: ' . $errors,
        ];
        foreach ($lines as $line) {
            if (defined('STDOUT')) {
                fwrite(STDOUT, $line . PHP_EOL);
            }
        }
        return ['employee_avatars' => $assigned];
    }
}
