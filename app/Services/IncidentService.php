<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\ClockInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\IncidentRepositoryInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\NotFoundException;
use Itams\Notifications\NotificationEvent;
use Itams\Support\Errors;

final class IncidentService
{
    private const TYPES = ['Fault', 'Damage', 'Software issue', 'Performance', 'Accessory missing', 'Loss', 'Theft', 'Other'];
    private const SEVERITIES = ['Critical', 'High', 'Medium', 'Low'];
    private const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];

    public function __construct(
        private readonly IncidentRepositoryInterface $incidents,
        private readonly AuthorizerInterface $auth,
        private readonly TransactionManagerInterface $tx,
        private readonly IdGeneratorInterface $ids,
        private readonly AuditLoggerInterface $audit,
        private readonly ClockInterface $clock,
        private readonly NotificationService $notifications,
    ) {
    }

    /** @return list<array<string,mixed>> */
    public function list(): array
    {
        $this->authorizeView();
        $today = $this->clock->today();
        return array_map(fn (array $r): array => $this->present($r, $today), $this->incidents->rows());
    }

    /** @return array{types:list<string>,severities:list<string>,statuses:list<string>} */
    public function facets(): array
    {
        $this->authorizeView();
        return ['types' => self::TYPES, 'severities' => self::SEVERITIES, 'statuses' => self::STATUSES];
    }

    /** @return array{open:int,progress:int,urgent:int,resolved30:int} */
    public function summary(): array
    {
        $this->authorizeView();
        $today = $this->clock->today();
        $rows = array_map(fn (array $r): array => $this->present($r, $today), $this->incidents->rows());
        $count = static fn (callable $m): int => count(array_filter($rows, $m));
        return [
            'open' => $count(static fn (array $r): bool => $r['status'] === 'Open'),
            'progress' => $count(static fn (array $r): bool => $r['status'] === 'In Progress'),
            'urgent' => $count(static fn (array $r): bool => !empty($r['urgent'])),
            'resolved30' => $count(fn (array $r): bool => $r['status'] === 'Resolved' && !empty($r['resolvedAt']) && $this->days((string) $r['resolvedAt'], $today) <= 30),
        ];
    }

    /** @return array<string,mixed> */
    public function formData(): array
    {
        $this->authorizeView();
        return [
            'today' => $this->clock->today(),
            'assets' => $this->incidents->reportableAssets(),
            'employees' => $this->incidents->activeEmployees(),
            'technicians' => $this->incidents->technicians(),
        ];
    }

    /** @return array<string,mixed>|null */
    public function get(string $id): ?array
    {
        $this->authorizeView();
        if (is_masked_person_id($id)) {
            $resolved = null;
            foreach ($this->incidents->rows() as $candidate) {
                if (mask_person_id((string) $candidate['id']) === $id) {
                    $resolved = (string) $candidate['id'];
                    break;
                }
            }
            if ($resolved === null) { return null; }
            $id = $resolved;
        }
        $row = $this->incidents->find($id);
        if (!$row) { return null; }
        $today = $this->clock->today();
        $present = $this->present($row, $today);
        $asset = $this->incidents->asset($row['assetId']);
        $repair = $row['repairId'] ? $this->incidents->repair((string) $row['repairId']) : null;
        $holderId = $this->incidents->activeAssignmentHolder($row['assetId']);
        $holder = $holderId ? $this->incidents->employee($holderId) : null;
        $lock = $this->incidents->hasOpenLock($row['assetId']);
        return [
            'row' => $present,
            'incident' => $row,
            'asset' => $asset,
            'product' => ['name' => $row['equipment']],
            'holder' => $holder['name'] ?? '',
            'repair' => $repair,
            'lock' => $lock ?? '',
            'location' => '—',
            'technicians' => $this->incidents->technicians(),
            'today' => $today,
        ];
    }

    /** @param array<string,mixed> $v */
    public function create(array $v): string
    {
        $actorId = $this->auth->userId();
        $isEmployee = $this->auth->roleId() === 'employee';
        if ($isEmployee) {
            $this->auth->authorize('incidents.report.own');
        } else {
            $this->auth->authorize('incidents.manage');
        }

        return $this->tx->run(function () use ($v, $actorId, $isEmployee): string {
            $assetId = trim((string) ($v['assetId'] ?? ''));
            $type = trim((string) ($v['type'] ?? ''));
            $severity = trim((string) ($v['severity'] ?? ''));
            $reportedBy = trim((string) ($v['reportedBy'] ?? ($isEmployee ? (string) $actorId : '')));
            $description = trim((string) ($v['description'] ?? ''));

            $errs = new Errors();
            $asset = $assetId !== '' ? $this->incidents->asset($assetId) : null;
            if (!$asset) { $errs->add('assetId', 'Choose an asset.'); }
            elseif ($asset['status'] === 'Retired') { $errs->add('assetId', $assetId . ' is retired.'); }
            elseif ($isEmployee) {
                $holder = $this->incidents->activeAssignmentHolder($assetId);
                if ($holder !== (string) $actorId) { $errs->add('assetId', 'You can only report issues for equipment assigned to you.'); }
                $reportedBy = (string) $actorId;
            }
            if (!in_array($type, self::TYPES, true)) { $errs->add('type', 'Choose the type of problem.'); }
            if (!in_array($severity, self::SEVERITIES, true)) { $errs->add('severity', 'Choose how severe it is.'); }
            $reporter = $reportedBy !== '' ? $this->incidents->employee($reportedBy) : null;
            if (!$reporter || $reporter['status'] !== 'active') { $errs->add('reportedBy', 'Choose who reported it.'); }
            if ($description === '') { $errs->add('description', 'Describe what happened.'); }
            $errs->throwIfAny();

            $id = $this->ids->next('incidents', 'INC-', 3);
            $this->incidents->insert($id, [
                'assetId' => $assetId, 'reportedBy' => $reportedBy, 'reportedAt' => $this->clock->today(), 'type' => $type,
                'severity' => $severity, 'description' => $description, 'status' => 'Open', 'assignedTo' => null,
                'resolution' => '', 'resolvedAt' => null, 'repairId' => null,
            ]);
            $this->audit->record('Incident reported', 'Incidents', $id . ' · ' . $assetId, null, ['type' => $type, 'severity' => $severity]);

            $critical = in_array($type, ['Loss', 'Theft'], true) || $severity === 'Critical';
            $this->notifications->notify(new NotificationEvent(
                key: 'incident.reported:' . $id,
                type: 'incident',
                category: $critical ? 'critical' : 'warning',
                title: $id . ' reported: ' . strtolower($type),
                message: $description,
                priority: $critical ? 'high' : 'normal',
                actorId: $actorId,
                referenceType: 'incident',
                referenceId: $id,
                path: '/maintenance/incidents/' . $id,
                toRoles: ['admin', 'it_staff'],
            ));
            return $id;
        });
    }

    public function start(string $id, string $techId): void
    {
        $this->auth->authorize('incidents.manage');
        $this->tx->run(function () use ($id, $techId): void {
            $row = $this->incidents->find($id) ?? throw new NotFoundException('Incident not found.');
            $this->assertOpen($row);
            $tech = $this->incidents->employee($techId);
            $errs = new Errors();
            if (!$tech || $tech['status'] !== 'active') { $errs->add('techId', 'Choose a technician.'); }
            $errs->throwIfAny();
            $this->incidents->update($id, [
                'status' => 'In Progress', 'assignedTo' => $techId, 'resolution' => (string) ($row['resolution'] ?? ''),
                'resolvedAt' => $row['resolvedAt'] ?: null, 'repairId' => $row['repairId'] ?: null,
            ]);
            $this->audit->record('Incident assigned', 'Incidents', $id . ' · ' . $row['assetId'], null, ['assignedTo' => $techId]);
            $this->notifications->notify(new NotificationEvent(
                key: 'incident.assigned:' . $id . ':' . $techId,
                type: 'incident',
                category: 'assignment',
                title: $id . ' assigned to you',
                message: (string) $row['description'],
                priority: 'normal',
                actorId: $this->auth->userId(),
                referenceType: 'incident',
                referenceId: $id,
                path: '/maintenance/incidents/' . $id,
                toEmployees: [$techId],
            ));
        });
    }

    public function resolve(string $id, string $resolution): void
    {
        $this->auth->authorize('incidents.manage');
        $this->tx->run(function () use ($id, $resolution): void {
            $row = $this->incidents->find($id) ?? throw new NotFoundException('Incident not found.');
            $this->assertOpen($row);
            $resolution = trim($resolution);
            $errs = new Errors();
            if ($resolution === '') { $errs->add('note', 'Describe how it was resolved.'); }
            $errs->throwIfAny();
            $repairId = $row['repairId'] ? (string) $row['repairId'] : null;
            if ($repairId) {
                $repair = $this->incidents->repair($repairId);
                if ($repair && in_array($repair['status'], ['Requested', 'In Progress', 'Awaiting Parts'], true)) {
                    throw new \Itams\Exceptions\RuleViolationException('Repair ' . $repairId . ' is still open. Complete the repair to resolve this incident.');
                }
            }
            $this->incidents->update($id, [
                'status' => 'Resolved', 'assignedTo' => $row['assignedTo'] ?: null, 'resolution' => $resolution,
                'resolvedAt' => $this->clock->today(), 'repairId' => $repairId,
            ]);
            $this->audit->record('Incident resolved', 'Incidents', $id . ' · ' . $row['assetId'], null, ['resolution' => $resolution]);
            $this->notifications->notify(new NotificationEvent(
                key: 'incident.resolved:' . $id,
                type: 'incident',
                category: 'success',
                title: $id . ' was resolved',
                message: $resolution,
                priority: 'normal',
                actorId: $this->auth->userId(),
                referenceType: 'incident',
                referenceId: $id,
                path: '/maintenance/incidents/' . $id,
                employeePath: '/report-issue',
                toEmployees: [(string) $row['reportedBy']],
            ));
        });
    }

    public function close(string $id, string $note): void
    {
        $this->auth->authorize('incidents.manage');
        $this->tx->run(function () use ($id, $note): void {
            $row = $this->incidents->find($id) ?? throw new NotFoundException('Incident not found.');
            $this->assertOpen($row);
            $note = trim($note);
            $errs = new Errors();
            if ($note === '') { $errs->add('note', 'Please give a reason.'); }
            $errs->throwIfAny();
            $repairId = $row['repairId'] ? (string) $row['repairId'] : null;
            if ($repairId) {
                $repair = $this->incidents->repair($repairId);
                if ($repair && in_array($repair['status'], ['Requested', 'In Progress', 'Awaiting Parts'], true)) {
                    throw new \Itams\Exceptions\RuleViolationException('Repair ' . $repairId . ' is still open. Cancel or complete it first.');
                }
            }
            $this->incidents->update($id, [
                'status' => 'Closed', 'assignedTo' => $row['assignedTo'] ?: null, 'resolution' => $note,
                'resolvedAt' => $this->clock->today(), 'repairId' => $repairId,
            ]);
            $this->audit->record('Incident closed', 'Incidents', $id . ' · ' . $row['assetId'], null, ['reason' => $note]);
        });
    }

    public function declareLost(string $id, string $note): void
    {
        $this->auth->authorize('incidents.manage');
        $this->tx->run(function () use ($id, $note): void {
            $row = $this->incidents->find($id) ?? throw new NotFoundException('Incident not found.');
            $this->assertOpen($row);
            if (!in_array((string) $row['type'], ['Loss', 'Theft'], true)) {
                throw new \Itams\Exceptions\RuleViolationException('Only a loss or theft report can declare equipment lost.');
            }
            $note = trim($note);
            $errs = new Errors();
            if ($note === '') { $errs->add('note', 'Please describe the search or police report.'); }
            $errs->throwIfAny();
            $this->incidents->update($id, [
                'status' => 'Resolved', 'assignedTo' => $row['assignedTo'] ?: null, 'resolution' => 'Declared lost: ' . $note,
                'resolvedAt' => $this->clock->today(), 'repairId' => $row['repairId'] ?: null,
            ]);
            $this->audit->record('Equipment declared lost (incident)', 'Incidents', $id . ' · ' . $row['assetId'], null, ['resolution' => 'Declared lost: ' . $note]);
        });
    }

    /** @param array<string,mixed> $row */
    private function assertOpen(array $row): void
    {
        if (!in_array((string) $row['status'], ['Open', 'In Progress'], true)) {
            throw new \Itams\Exceptions\RuleViolationException($row['id'] . ' is already ' . strtolower((string) $row['status']) . '.');
        }
    }

    private function authorizeView(): void
    {
        if ($this->auth->can('incidents.manage') || $this->auth->can('incidents.report.own')) {
            return;
        }
        $this->auth->authorize('incidents.manage');
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function present(array $r, string $today): array
    {
        $status = (string) $r['status'];
        $open = in_array($status, ['Open', 'In Progress'], true);
        $reportedAt = (string) $r['reportedAt'];
        $ageDays = $open && $reportedAt !== '' ? $this->days($reportedAt, $today) : 0;
        return [
            'id' => $r['id'], 'tag' => $r['tag'], 'equipment' => $r['equipment'], 'serial' => $r['serial'],
            'type' => $r['type'], 'severity' => $r['severity'], 'description' => $r['description'], 'status' => $status,
            'reporter' => $r['reporter'], 'reportedAt' => $reportedAt, 'resolvedAt' => (string) $r['resolvedAt'],
            'assignee' => (string) $r['assignee'], 'repairId' => (string) $r['repairId'], 'open' => $open,
            'ageDays' => $ageDays, 'urgent' => $open && in_array((string) $r['severity'], ['Critical', 'High'], true),
        ];
    }

    private function days(string $a, string $b): int
    {
        return (int) round((strtotime($b . 'T00:00:00Z') - strtotime($a . 'T00:00:00Z')) / 86400);
    }
}
