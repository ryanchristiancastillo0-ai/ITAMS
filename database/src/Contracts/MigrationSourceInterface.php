<?php
declare(strict_types=1);

namespace Itams\Database\Contracts;

use Itams\Database\Migration;

/** Where migrations come from (a folder of .sql files today; could be anything). Returned in run order. */
interface MigrationSourceInterface
{
    /** @return list<Migration> */
    public function all(): array;
}
