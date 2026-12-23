<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\PreferenceRepositoryInterface;
use Itams\Exceptions\ValidationException;

/** The signed-in person's own interface preferences. The person is always the session user; no id is accepted from the request. */
final class PreferenceService
{
    public const THEMES = ['light', 'dark', 'system'];
    public const DEFAULT_THEME = 'light';

    public function __construct(
        private readonly PreferenceRepositoryInterface $prefs,
        private readonly AuthorizerInterface $auth,
        private readonly ClockInterface $clock,
    ) {
    }

    /** @return array{theme:string} */
    public function get(): array
    {
        return ['theme' => $this->theme()];
    }

    public function theme(): string
    {
        $t = $this->prefs->theme($this->auth->userId());
        return in_array($t, self::THEMES, true) ? $t : self::DEFAULT_THEME;
    }

    /** @param array<string,mixed> $patch @return array{theme:string} */
    public function update(array $patch): array
    {
        $theme = $patch['theme'] ?? null;
        if (!is_string($theme) || !in_array($theme, self::THEMES, true)) {
            throw new ValidationException(['theme' => 'Choose light, dark or system.']);
        }
        $this->prefs->saveTheme($this->auth->userId(), $theme, $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'));
        return ['theme' => $theme];
    }
}
