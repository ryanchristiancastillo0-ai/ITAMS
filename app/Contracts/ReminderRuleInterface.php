<?php
declare(strict_types=1);

namespace Itams\Contracts;

use Itams\Notifications\NotificationEvent;

/** One scheduled check ("warranty ending soon", "loan overdue"). Add a rule = add a class and list it in app/bootstrap.php. */
interface ReminderRuleInterface
{
    public function name(): string;

    /** @return iterable<NotificationEvent> events for conditions that are true on $today (Y-m-d); resolved conditions simply produce nothing */
    public function events(string $today): iterable;
}
