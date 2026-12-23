<?php
declare(strict_types=1);

namespace Itams\Database;

use RuntimeException;

/** Reads a .env file into an immutable map. Real environment variables win over the file. */
final class Env
{
    /** @param array<string,string> $values */
    private function __construct(private readonly array $values)
    {
    }

    public static function load(string $file): self
    {
        if (!is_file($file)) {
            throw new RuntimeException("Missing $file. Copy .env.example to .env and fill in your database settings.");
        }
        $values = [];
        foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#' || !str_contains($line, '=')) {
                continue;
            }
            [$key, $value] = explode('=', $line, 2);
            $value = trim($value);
            if (strlen($value) >= 2 && ($value[0] === '"' || $value[0] === "'") && $value[-1] === $value[0]) {
                $value = substr($value, 1, -1);
            }
            $values[trim($key)] = $value;
        }
        return new self($values);
    }

    public function get(string $key, ?string $default = null): ?string
    {
        $env = getenv($key);
        return $env !== false ? $env : ($this->values[$key] ?? $default);
    }

    public function require(string $key): string
    {
        $v = $this->get($key);
        if ($v === null || $v === '') {
            throw new RuntimeException("Missing required setting $key in .env");
        }
        return $v;
    }
}
