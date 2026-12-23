<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

use Itams\Database\Contracts\SeederInterface;
use Itams\Database\Contracts\TableWriterInterface;
use InvalidArgumentException;

/**
 * Runs a list of seeders in order. Open for extension: a new seeder is one more entry in the list
 * built by bin/seed.php; this class never changes.
 */
final class DatabaseSeeder
{
    /** @var callable(string):void */
    private $report;

    /** @param list<SeederInterface> $seeders in dependency order */
    public function __construct(private readonly array $seeders, private readonly TableWriterInterface $writer, ?callable $report = null)
    {
        $this->report = $report ?? static function (string $line): void {
        };
    }

    /** @param list<string> $only seeder names; empty means all. @return array<string,int> */
    public function run(array $only = []): array
    {
        $names = array_map(static fn (SeederInterface $s): string => $s->name(), $this->seeders);
        foreach ($only as $wanted) {
            if (!in_array($wanted, $names, true)) {
                throw new InvalidArgumentException("Unknown seeder $wanted. Available: " . implode(', ', $names));
            }
        }
        $totals = [];
        $this->writer->withoutForeignKeyChecks(function () use ($only, &$totals): void {
            foreach ($this->seeders as $seeder) {
                if ($only !== [] && !in_array($seeder->name(), $only, true)) {
                    continue;
                }
                foreach ($seeder->run() as $table => $count) {
                    $totals[$table] = $count;
                    ($this->report)(sprintf('  %-20s %-22s %5d rows', $seeder->name(), $table, $count));
                }
            }
        });
        return $totals;
    }
}
