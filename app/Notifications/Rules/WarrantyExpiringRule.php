<?php
declare(strict_types=1);

namespace Itams\Notifications\Rules;

use Itams\Contracts\ReminderRuleInterface;
use Itams\Notifications\NotificationEvent;

final class WarrantyExpiringRule extends RuleBase implements ReminderRuleInterface
{
    private const WINDOW_DAYS = 30;

    public function name(): string
    {
        return 'warranty-expiring';
    }

    public function events(string $today): iterable
    {
        $rows = $this->rows(
            "SELECT a.id, a.warranty_end, p.name AS product FROM assets a JOIN products p ON p.id = a.product_id
             WHERE a.status <> 'Retired' AND a.warranty_end IS NOT NULL AND a.warranty_end >= ? AND a.warranty_end <= ? ORDER BY a.warranty_end, a.id",
            [$today, $this->plusDays($today, self::WINDOW_DAYS)]
        );
        foreach ($rows as $r) {
            $days = $this->daysBetween($today, (string) $r['warranty_end']);
            yield new NotificationEvent(
                key: 'warranty.expiring:' . $r['id'] . ':' . $r['warranty_end'], type: 'warranty', category: 'warning', priority: $days <= 7 ? 'high' : 'normal',
                title: 'The warranty for ' . $r['id'] . ' expires ' . $this->inDays($days) . '.', message: (string) $r['product'],
                referenceType: 'asset', referenceId: (string) $r['id'], path: '/inventory/assets/' . $r['id'], toRoles: ['it_staff'],
            );
        }
    }
}
