<?php
declare(strict_types=1);

namespace Itams\Infrastructure;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\IdGeneratorInterface;
use PDO;

/** Writes audit_logs rows attributed to the signed-in user. Insert-only by design. */
final class PdoAuditLogger implements AuditLoggerInterface
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly IdGeneratorInterface $ids,
        private readonly AuthorizerInterface $auth,
        private readonly ClockInterface $clock,
    ) {
    }

    public function record(string $action, string $module, string $record, ?array $before = null, ?array $after = null, string $reason = ''): void
    {
        $this->pdo->prepare(
            'INSERT INTO audit_logs (id, occurred_at, actor_id, actor_name, role_label, module, action, record, before_state, after_state, reason)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $this->ids->next('audit', 'AUD-', 6),
            $this->clockNow(),
            $this->auth->userId() ?: null,
            $this->auth->userName() ?: 'System',
            $this->auth->roleLabel() ?: null,
            $module,
            $action,
            $record,
            $before === null ? null : json_encode($before, JSON_UNESCAPED_UNICODE),
            $after === null ? null : json_encode($after, JSON_UNESCAPED_UNICODE),
            $reason === '' ? null : $reason,
        ]);
    }

    private function clockNow(): string
    {
        return $this->clock->now()->format('Y-m-d H:i:s');
    }
}
