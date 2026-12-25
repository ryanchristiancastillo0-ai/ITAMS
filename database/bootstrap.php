<?php
declare(strict_types=1);

/**
 * Composition root for the CLI tools: the only place that knows which concrete classes exist and how they connect.
 * Everything else receives its collaborators through constructors.
 */
define('BASE_PATH', dirname(__DIR__));
require BASE_PATH . '/app/autoload.php';
require_once BASE_PATH . '/app/Core/helpers.php';

use Itams\Database\Env;
use Itams\Database\PdoConnectionFactory;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

function itams_env(): Env
{
    return Env::load(BASE_PATH . '/.env');
}

function itams_pdo(Env $env): PDO
{
    return (new PdoConnectionFactory($env))->create();
}

function itams_say(string $line): void
{
    fwrite(STDOUT, $line . PHP_EOL);
}
