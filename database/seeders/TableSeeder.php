<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

use Itams\Database\Contracts\RowSourceInterface;
use Itams\Database\Contracts\SeederInterface;
use Itams\Database\Contracts\TableWriterInterface;

/**
 * Base for seeders that copy rows from a RowSource into tables. A subclass only declares WHICH tables (in order);
 * reading and writing are injected, so adding a seeder never means touching this class.
 */
abstract class TableSeeder implements SeederInterface
{
    public function __construct(protected readonly RowSourceInterface $rows, protected readonly TableWriterInterface $writer)
    {
    }

    /** @return list<string> tables in insert order */
    abstract protected function tables(): array;

    public function name(): string
    {
        return (new \ReflectionClass($this))->getShortName();
    }

    public function run(): array
    {
        $written = [];
        foreach (array_reverse($this->tables()) as $table) {
            $this->writer->truncate($table);
        }
        foreach ($this->tables() as $table) {
            $written[$table] = $this->writer->insert($table, $this->rows->rows($table));
        }
        return $written;
    }
}
