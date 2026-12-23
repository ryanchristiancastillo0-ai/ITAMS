<?php
declare(strict_types=1);

namespace Itams\Notifications\Rules;

use Itams\Contracts\ReminderRuleInterface;
use Itams\Notifications\NotificationEvent;

final class LowStockRule extends RuleBase implements ReminderRuleInterface
{
    public function name(): string
    {
        return 'low-stock';
    }

    public function events(string $today): iterable
    {
        $rows = $this->rows(
            "SELECT p.id, p.name, p.min_stock, COALESCE(SUM(b.qty), 0) AS qty
             FROM products p LEFT JOIN supply_balances b ON b.product_id = p.id
             WHERE p.tracking = 'quantity' AND p.is_active = 1 AND p.min_stock > 0
             GROUP BY p.id, p.name, p.min_stock HAVING COALESCE(SUM(b.qty), 0) < p.min_stock ORDER BY p.id"
        );
        $month = substr($today, 0, 7); // a product that stays low is mentioned once a month, not on every run
        foreach ($rows as $r) {
            $out = (int) $r['qty'] === 0;
            yield new NotificationEvent(
                key: 'stock.' . ($out ? 'out' : 'low') . ':' . $r['id'] . ':' . $month, type: 'stock', category: $out ? 'critical' : 'warning', priority: 'high',
                title: $r['name'] . ($out ? ' is out of stock.' : ' is below its minimum stock.'),
                message: 'On hand ' . (int) $r['qty'] . ' · minimum ' . (int) $r['min_stock'],
                referenceType: 'product', referenceId: (string) $r['id'], path: '/inventory/supplies', toRoles: ['it_staff', 'admin'],
            );
        }
    }
}
