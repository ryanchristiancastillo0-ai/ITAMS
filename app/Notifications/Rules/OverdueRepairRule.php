<?php
declare(strict_types=1);

namespace Itams\Notifications\Rules;

use Itams\Contracts\ReminderRuleInterface;
use Itams\Notifications\NotificationEvent;

final class OverdueRepairRule extends RuleBase implements ReminderRuleInterface
{
    public function name(): string
    {
        return 'overdue-repairs';
    }

    public function events(string $today): iterable
    {
        $rows = $this->rows(
            "SELECT r.id, r.asset_id, r.expected_date, p.name AS product FROM repairs r JOIN assets a ON a.id = r.asset_id JOIN products p ON p.id = a.product_id
             WHERE r.completed_at IS NULL AND r.status NOT IN ('Completed', 'Cancelled', 'Closed') AND r.expected_date IS NOT NULL AND r.expected_date < ? ORDER BY r.expected_date, r.id",
            [$today]
        );
        foreach ($rows as $r) {
            $late = -$this->daysBetween($today, (string) $r['expected_date']);
            yield new NotificationEvent(
                key: 'repair.overdue:' . $r['id'] . ':' . $r['expected_date'], type: 'repair', category: 'critical', priority: 'high',
                title: 'The repair for ' . $r['asset_id'] . ' is ' . $late . ' day' . ($late === 1 ? '' : 's') . ' overdue.', message: (string) $r['product'],
                referenceType: 'repair', referenceId: (string) $r['id'], path: '/maintenance/repairs/' . $r['id'], toRoles: ['it_staff'],
            );
        }
    }
}
