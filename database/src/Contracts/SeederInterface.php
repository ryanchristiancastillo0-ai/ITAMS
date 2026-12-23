<?php
declare(strict_types=1);

namespace Itams\Database\Contracts;

interface SeederInterface
{
    /** Short name shown in output and accepted by `bin/seed.php --only=Name`. */
    public function name(): string;

    /** @return array<string,int> table => rows written */
    public function run(): array;
}
