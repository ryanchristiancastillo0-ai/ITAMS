<?php
declare(strict_types=1);

namespace Itams\Http\Controllers;

use Itams\Contracts\AuthorizerInterface;
use Itams\Http\JsonResponder;
use Itams\Http\Request;
use Itams\Http\Response;
use PDO;

final class ShellController
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly AuthorizerInterface $auth,
        private readonly JsonResponder $json,
    ) {
    }

    public function counters(Request $r): Response
    {
        $out = ['requests' => 0, 'returns' => 0, 'incidents' => 0];

        if ($this->auth->can('incidents.manage')) {
            try {
                $out['incidents'] = (int) $this->pdo->query("SELECT COUNT(*) FROM incidents WHERE status = 'Open'")->fetchColumn();
            } catch (\Throwable $e) {
                $out['incidents'] = 0;
            }
        }

        if ($this->auth->can('requests.review')) {
            try {
                $out['requests'] = (int) $this->pdo->query("SELECT COUNT(*) FROM requests WHERE status = 'Pending'")->fetchColumn();
            } catch (\Throwable $e) {
                $out['requests'] = 0;
            }
        }

        if ($this->auth->can('returns.process')) {
            try {
                $out['returns'] = (int) $this->pdo->query("SELECT COUNT(*) FROM returns WHERE status = 'Pending'")->fetchColumn();
            } catch (\Throwable $e) {
                $out['returns'] = 0;
            }
        }

        return $this->json->ok($out);
    }
}
