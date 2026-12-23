<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuditLoggerInterface;
use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\IdGeneratorInterface;
use Itams\Contracts\LocationRepositoryInterface;
use Itams\Contracts\TransactionManagerInterface;
use Itams\Exceptions\NotFoundException;
use Itams\Exceptions\RuleViolationException;
use Itams\Support\Errors;
use Itams\Support\Text;

final class LocationService
{
    public const TYPES = ['Site', 'Floor', 'Room', 'Storage area'];

    public function __construct(
        private readonly LocationRepositoryInterface $locations,
        private readonly AuthorizerInterface $auth,
        private readonly TransactionManagerInterface $tx,
        private readonly IdGeneratorInterface $ids,
        private readonly AuditLoggerInterface $audit,
    ) {
    }

    /** Locations in hierarchy order (each site followed by what is inside it), with how much sits in each. @return list<array<string,mixed>> */
    public function list(): array
    {
        $all = $this->locations->all();
        $byParent = [];
        $names = [];
        foreach ($all as $l) {
            $byParent[(string) ($l['parentId'] ?? '')][] = $l;
            $names[$l['id']] = $l['name'];
        }
        $out = [];
        $walk = function (string $parent, int $depth) use (&$walk, &$out, $byParent, $names): void {
            foreach ($byParent[$parent] ?? [] as $l) {
                $out[] = $l + ['parent' => $l['parentId'] !== null ? ($names[$l['parentId']] ?? '') : '', 'depth' => $depth, 'children' => count($byParent[$l['id']] ?? [])];
                $walk($l['id'], $depth + 1);
            }
        };
        $walk('', 0);
        return $out;
    }

    /** @return array{parents:list<array{id:string,name:string,type:string}>} */
    public function formData(): array
    {
        $parents = [];
        foreach ($this->locations->snapshot() as $l) {
            if ($l['type'] === 'Site' || $l['type'] === 'Floor') {
                $parents[] = ['id' => $l['id'], 'name' => $l['name'], 'type' => $l['type']];
            }
        }
        return ['parents' => $parents];
    }

    /** @param array<string,mixed> $v @return string the location id */
    public function save(array $v, ?string $id = null): string
    {
        $this->auth->authorize('locations.manage');
        return $this->tx->run(function () use ($v, $id): string {
            $name = Text::clean($v['name'] ?? '');
            $type = (string) ($v['type'] ?? '');
            $parentId = trim((string) ($v['parentId'] ?? ''));
            $current = $id !== null ? ($this->locations->find($id) ?? throw new NotFoundException('Location not found.')) : null;
            $all = $this->locations->snapshot();
            $byId = [];
            foreach ($all as $l) {
                $byId[$l['id']] = $l;
            }

            $errs = new Errors();
            if (mb_strlen($name) < 2) {
                $errs->add('name', 'Enter the location name.');
            } elseif (mb_strlen($name) > 120) {
                $errs->add('name', 'Use 120 characters or fewer.');
            } elseif ($this->locations->nameTaken($name, $id)) {
                $errs->add('name', 'A location with this name already exists.');
            }
            if (!in_array($type, self::TYPES, true)) {
                $errs->add('type', 'Choose a type.');
            }
            if ($type === 'Site') {
                $parentId = '';
            } elseif (!isset($byId[$parentId]) || !in_array($byId[$parentId]['type'], ['Site', 'Floor'], true)) {
                $errs->add('parentId', 'Choose the site or floor it is inside.');
            } elseif ($current !== null && ($parentId === $current['id'] || in_array($parentId, $this->descendants($all, $current['id']), true))) {
                $errs->add('parentId', 'A location cannot be inside itself.');
            }
            if ($current !== null && $type !== $current['type']) {
                if ($current['type'] === 'Storage area' && $this->locations->supplyUnits($current['id']) > 0) {
                    $errs->add('type', 'It holds supply stock, so it must stay a storage area.');
                }
                if ($this->locations->childCount($current['id']) > 0 && $type !== 'Site' && $type !== 'Floor') {
                    $errs->add('type', 'It contains other locations, so it must be a site or a floor.');
                }
            }
            $errs->throwIfAny();

            $parent = $parentId === '' ? null : $parentId;
            if ($current !== null) {
                $this->locations->update($current['id'], $name, $type, $parent);
                $this->audit->record('Location updated', 'Locations', $current['id'] . ' · ' . $name,
                    ['name' => $current['name'], 'type' => $current['type'], 'parent' => $current['parentId']], ['name' => $name, 'type' => $type, 'parent' => $parent]);
                return $current['id'];
            }
            $newId = $this->ids->next('locations', 'LOC-', 2);
            $this->locations->insert($newId, $name, $type, $parent);
            $this->audit->record('Location added', 'Locations', $newId . ' · ' . $name, null, ['type' => $type, 'parent' => $parent]);
            return $newId;
        });
    }

    /** Remove a location nothing has ever used. Anything that still points at it blocks the removal. */
    public function remove(string $id): void
    {
        $this->auth->authorize('locations.manage');
        $this->tx->run(function () use ($id): void {
            $loc = $this->locations->find($id) ?? throw new NotFoundException('Location not found.');
            if ($this->locations->childCount($id) > 0) {
                throw new RuleViolationException($loc['name'] . ' contains other locations. Remove or move them first.');
            }
            if (!$this->locations->delete($id)) {
                throw new RuleViolationException($loc['name'] . ' is used by existing records (stock, assets, receipts or departments), so it cannot be removed.');
            }
            $this->audit->record('Location removed', 'Locations', $id . ' · ' . $loc['name']);
        });
    }

    /** @param list<array{id:string,parentId:?string}> $all @return list<string> */
    private function descendants(array $all, string $id): array
    {
        $found = [];
        $stack = [$id];
        while ($stack) {
            $current = array_pop($stack);
            foreach ($all as $l) {
                if ($l['parentId'] === $current && !in_array($l['id'], $found, true)) {
                    $found[] = $l['id'];
                    $stack[] = $l['id'];
                }
            }
        }
        return $found;
    }
}
