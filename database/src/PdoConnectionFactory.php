<?php
declare(strict_types=1);

namespace Itams\Database;

use PDO;

/** Builds the one PDO connection from settings. Strict, exceptions on error, real prepared statements. */
final class PdoConnectionFactory
{
    public function __construct(private readonly Env $env)
    {
    }

    public function create(): PDO
    {
        // DB_DSN (optional) replaces the host/port/name settings, e.g. a unix socket: mysql:unix_socket=/tmp/mysql.sock;dbname=itams;charset=utf8mb4
        $custom = $this->env->get('DB_DSN', '');
        $dsn = $custom !== '' ? $custom : sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            $this->env->get('DB_HOST', '127.0.0.1'),
            $this->env->get('DB_PORT', '3306'),
            $this->env->require('DB_DATABASE'),
        );
        $user = $custom !== '' ? (string) $this->env->get('DB_USERNAME', '') : $this->env->require('DB_USERNAME');
        return new PDO($dsn, $user, $this->env->get('DB_PASSWORD', ''), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }
}
