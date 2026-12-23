<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\NotificationRepositoryInterface;
use Itams\Exceptions\ValidationException;
use Itams\Notifications\NotificationCatalog;

/** A person's notification settings: sound (off until they turn it on), toast pop-ups (on), which kinds they mute, and the account-wide push switch. */
final class NotificationPreferenceService
{
    /** @var array{sound:bool,toast:bool,mutedTypes:list<string>,pushEnabled:bool}|null */
    private ?array $cache = null;

    public function __construct(
        private readonly NotificationRepositoryInterface $notifications,
        private readonly AuthorizerInterface $auth,
        private readonly ClockInterface $clock,
    ) {
    }

    /** @return array{sound:bool,toast:bool,mutedTypes:list<string>,pushEnabled:bool} */
    public function get(): array
    {
        return $this->cache ??= $this->notifications->preferences($this->auth->userId()) ?? ['sound' => false, 'toast' => true, 'mutedTypes' => [], 'pushEnabled' => true];
    }

    /** @return list<string> */
    public function mutedTypes(): array
    {
        return $this->get()['mutedTypes'];
    }

    /**
     * @param array<string,mixed> $patch any of sound, toast, mutedTypes, pushEnabled
     * @return array{sound:bool,toast:bool,mutedTypes:list<string>,pushEnabled:bool}
     */
    public function update(array $patch): array
    {
        $current = $this->get();
        $errs = [];
        foreach (['sound', 'toast', 'pushEnabled'] as $k) {
            if (array_key_exists($k, $patch)) {
                if (!is_bool($patch[$k])) {
                    $errs[$k] = 'Must be true or false.';
                } else {
                    $current[$k] = $patch[$k];
                }
            }
        }
        if (array_key_exists('mutedTypes', $patch)) {
            $muted = $patch['mutedTypes'];
            if (!is_array($muted) || array_diff($muted, NotificationCatalog::TYPES) !== []) {
                $errs['mutedTypes'] = 'Unknown notification type.';
            } else {
                $current['mutedTypes'] = array_values(array_unique($muted));
            }
        }
        if ($errs !== []) {
            throw new ValidationException($errs);
        }
        $this->notifications->savePreferences($this->auth->userId(), $current, $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'));
        return $this->cache = $current;
    }
}
