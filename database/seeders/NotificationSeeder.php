<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

final class NotificationSeeder extends TableSeeder
{
    protected function tables(): array
    {
        return ['notifications', 'notification_preferences'];
    }
}
