<?php
declare(strict_types=1);

namespace Itams\Notifications\Rules;

use Itams\Contracts\ReminderRuleInterface;
use Itams\Notifications\NotificationEvent;

/** Loans that are due within three days (warn the borrower) or already overdue (tell the borrower and IT Staff). */
final class LoanReminderRule extends RuleBase implements ReminderRuleInterface
{
    private const SOON_DAYS = 3;

    public function name(): string
    {
        return 'loan-reminders';
    }

    public function events(string $today): iterable
    {
        $rows = $this->rows(
            "SELECT x.id, x.asset_id, x.holder_id, x.expected_return, p.name AS product, e.name AS holder
             FROM assignments x JOIN assets a ON a.id = x.asset_id JOIN products p ON p.id = a.product_id JOIN employees e ON e.id = x.holder_id
             WHERE x.status = 'active' AND x.kind = 'loan' AND x.holder_type = 'employee' AND x.expected_return IS NOT NULL AND x.expected_return <= ? ORDER BY x.expected_return, x.id",
            [$this->plusDays($today, self::SOON_DAYS)]
        );
        foreach ($rows as $r) {
            $days = $this->daysBetween($today, (string) $r['expected_return']);
            if ($days >= 0) {
                yield new NotificationEvent(
                    key: 'loan.due:' . $r['id'] . ':' . $r['expected_return'], type: 'return', category: 'warning',
                    title: 'The loan of ' . $r['asset_id'] . ' is due ' . $this->inDays($days) . '.', message: (string) $r['product'],
                    referenceType: 'assignment', referenceId: (string) $r['id'], path: '/assignments/' . $r['id'], employeePath: '/my-assets', toEmployees: [(string) $r['holder_id']],
                );
            } else {
                $late = -$days;
                yield new NotificationEvent(
                    key: 'loan.overdue:' . $r['id'] . ':' . $r['expected_return'], type: 'return', category: 'critical', priority: 'high',
                    title: $r['asset_id'] . ' is ' . $late . ' day' . ($late === 1 ? '' : 's') . ' overdue.', message: $r['holder'] . ' · ' . $r['product'],
                    referenceType: 'assignment', referenceId: (string) $r['id'], path: '/assignments/' . $r['id'], employeePath: '/my-assets',
                    toEmployees: [(string) $r['holder_id']], toRoles: ['it_staff'],
                );
            }
        }
    }
}
