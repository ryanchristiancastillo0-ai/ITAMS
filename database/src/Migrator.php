<?php
declare(strict_types=1);

namespace Itams\Database;

use Itams\Database\Contracts\MigrationLogInterface;
use Itams\Database\Contracts\MigrationSourceInterface;
use Itams\Database\Contracts\SchemaResetInterface;
use Itams\Database\Contracts\SqlExecutorInterface;
use RuntimeException;
use Throwable;

/**
 * Orchestrates migrations. It knows the workflow (pending, batches, rollback) but nothing about files or PDO:
 * all of that arrives through interfaces, so each piece can be replaced or tested alone.
 */
final class Migrator
{
    /** @var callable(string):void */
    private $report;

    public function __construct(
        private readonly MigrationSourceInterface $source,
        private readonly MigrationLogInterface $log,
        private readonly SqlExecutorInterface $sql,
        private readonly SchemaResetInterface $schema,
        ?callable $report = null,
    ) {
        $this->report = $report ?? static function (string $line): void {
        };
    }

    /** @return list<string> names that ran */
    public function migrate(): array
    {
        $this->log->prepare();
        $done = $this->log->applied();
        $pending = array_values(array_filter($this->source->all(), static fn (Migration $m): bool => !isset($done[$m->name])));
        if ($pending === []) {
            ($this->report)('Nothing to migrate.');
            return [];
        }
        $batch = $this->log->nextBatch();
        $ran = [];
        foreach ($pending as $migration) {
            $this->apply($migration->up, $migration->name, 'migrating');
            $this->log->record($migration->name, $batch);
            $ran[] = $migration->name;
            ($this->report)("  migrated   {$migration->name}");
        }
        return $ran;
    }

    /** Undo the most recent batch, newest first. @return list<string> */
    public function rollback(): array
    {
        $this->log->prepare();
        $applied = $this->log->applied();
        if ($applied === []) {
            ($this->report)('Nothing to roll back.');
            return [];
        }
        $last = max($applied);
        $byName = [];
        foreach ($this->source->all() as $m) {
            $byName[$m->name] = $m;
        }
        $names = array_reverse(array_keys(array_filter($applied, static fn (int $b): bool => $b === $last)));
        foreach ($names as $name) {
            if (!isset($byName[$name])) {
                throw new RuntimeException("Cannot roll back $name: its file is missing.");
            }
            $this->apply($byName[$name]->down, $name, 'rolling back');
            $this->log->forget($name);
            ($this->report)("  rolled back $name");
        }
        return $names;
    }

    /** Drop everything, then migrate again. Destructive: the caller must have confirmed. @return list<string> */
    public function fresh(): array
    {
        $this->schema->dropAllTables();
        ($this->report)('Dropped all tables.');
        return $this->migrate();
    }

    /** @return list<array{name:string,batch:?int}> */
    public function status(): array
    {
        $this->log->prepare();
        $done = $this->log->applied();
        $rows = [];
        foreach ($this->source->all() as $m) {
            $rows[] = ['name' => $m->name, 'batch' => $done[$m->name] ?? null];
        }
        return $rows;
    }

    /** @param list<string> $statements */
    private function apply(array $statements, string $name, string $verb): void
    {
        foreach ($statements as $statement) {
            try {
                $this->sql->execute($statement);
            } catch (Throwable $e) {
                throw new RuntimeException("Failed while $verb $name: " . $e->getMessage(), 0, $e);
            }
        }
    }
}
