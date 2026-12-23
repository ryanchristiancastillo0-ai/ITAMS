<?php
declare(strict_types=1);

namespace Itams\Notifications;

use Itams\Contracts\ClockInterface;
use Itams\Contracts\ReminderRuleInterface;
use Itams\Services\NotificationService;

/** Runs every rule once. Safe to run as often as you like: an event a person already has is skipped. */
final class ReminderRunner
{
    /** @param list<ReminderRuleInterface> $rules */
    public function __construct(private readonly array $rules, private readonly NotificationService $notifications, private readonly ClockInterface $clock)
    {
    }

    /** @return array<string,int> rule name => notifications newly created */
    public function run(): array
    {
        $today = $this->clock->today();
        $out = [];
        foreach ($this->rules as $rule) {
            $n = 0;
            foreach ($rule->events($today) as $event) {
                $n += $this->notifications->notify($event);
            }
            $out[$rule->name()] = $n;
        }
        return $out;
    }
}
