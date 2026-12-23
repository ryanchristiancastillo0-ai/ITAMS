<?php
declare(strict_types=1);

namespace Itams\Database;

use Itams\Database\Contracts\RowSourceInterface;
use RuntimeException;

/** Reads database/seeders/data/<table>.json (exported from the demo data, see export-demo-data.mjs). */
final class JsonRowSource implements RowSourceInterface
{
    public function __construct(private readonly string $directory)
    {
    }

    public function rows(string $table): array
    {
        $file = rtrim($this->directory, '/\\') . '/' . $table . '.json';
        if (!is_file($file)) {
            throw new RuntimeException("No seed data for table $table ($file).");
        }
        $rows = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
        return is_array($rows) ? $rows : [];
    }
}
