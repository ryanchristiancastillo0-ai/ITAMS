<?php
declare(strict_types=1);

namespace Itams\Notifications\Rules;

use Itams\Contracts\ReminderRuleInterface;
use Itams\Notifications\NotificationEvent;

final class PendingAcknowledgementRule extends RuleBase implements ReminderRuleInterface
{
    private const AFTER_DAYS = 2;

    public function name(): string
    {
        return 'pending-acknowledgement';
    }

    public function events(string $today): iterable
    {
        $rows = $this->rows(
            "SELECT x.id, x.asset_id, x.holder_id, p.name AS product FROM assignments x JOIN assets a ON a.id = x.asset_id JOIN products p ON p.id = a.product_id
             WHERE x.status = 'active' AND x.holder_type = 'employee' AND x.is_acknowledged = 0 AND x.start_date <= ? ORDER BY x.start_date, x.id",
            [$this->plusDays($today, -self::AFTER_DAYS)]
        );
        foreach ($rows as $r) {
            yield new NotificationEvent(
                key: 'ack.pending:' . $r['id'], type: 'assignment', category: 'pending', title: 'Please confirm you received ' . $r['asset_id'] . '.', message: (string) $r['product'],
                referenceType: 'assignment', referenceId: (string) $r['id'], path: '/assignments/' . $r['id'], employeePath: '/my-assets', toEmployees: [(string) $r['holder_id']],
            );
        }
    }
}
