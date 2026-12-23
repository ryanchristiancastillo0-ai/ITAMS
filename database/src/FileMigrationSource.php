<?php
declare(strict_types=1);

namespace Itams\Database;

use Itams\Database\Contracts\MigrationSourceInterface;
use RuntimeException;

/** Reads database/migrations/*.sql in filename order (001_, 002_, ...). */
final class FileMigrationSource implements MigrationSourceInterface
{
    public function __construct(private readonly string $directory, private readonly SqlMigrationParser $parser)
    {
    }

    public function all(): array
    {
        $files = glob(rtrim($this->directory, '/\\') . '/*.sql') ?: [];
        sort($files, SORT_STRING);
        $migrations = [];
        foreach ($files as $file) {
            $contents = file_get_contents($file);
            if ($contents === false) {
                throw new RuntimeException("Cannot read migration file $file");
            }
            $migrations[] = $this->parser->parse(basename($file, '.sql'), $contents);
        }
        return $migrations;
    }
}
