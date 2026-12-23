<?php
/** Role-aware sidebar rendered from config/navigation.php. Hrefs are prefixed with the signed-in portal. */
$role = Auth::role();
$navConfig = require BASE_PATH . '/config/navigation.php';
$prefix = '/' . Auth::prefix();

/** Does the signed-in role see this item? (`roles` restricts to named roles; `cap` is a capability or any-of list.) */
$visible = static function (array $item) use ($role): bool {
    if (isset($item['roles']) && !in_array($role, $item['roles'], true)) {
        return false;
    }
    foreach ((array) ($item['cap'] ?? []) as $cap) {
        if (Auth::can($cap)) {
            return true;
        }
    }
    return empty($item['cap']);
};
$label = static fn (array $item): string => $item['as'][$role] ?? $item['label'];

$items = [];
foreach ($navConfig['main'] as $item) {
    if (!$visible($item)) { continue; }
    if (isset($item['children'])) {
        $item['children'] = array_values(array_filter($item['children'], $visible));
        if (!$item['children']) { continue; }
    }
    $items[] = $item;
}
$bottom = array_values(array_filter($navConfig['bottom'], $visible));

$current = rtrim(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/', '/') ?: '/';

/** A detail page (e.g. /admin/inventory/assets/AST-000001) keeps its section highlighted. */
$isCurrent = static function (string $href, bool $exact = false) use ($current, $prefix): bool {
    $full = $prefix . $href;
    return $full === $current || (!$exact && $href !== '/dashboard' && str_starts_with($current, $full . '/'));
};

/** Render one flat link row. */
$link = static function (array $item) use ($isCurrent, $prefix, $label): void {
    $on = $isCurrent($item['href']); ?>
    <li>
        <a class="nav-item<?= $on ? ' is-active' : '' ?>" href="<?= e($prefix . $item['href']) ?>"<?= $on ? ' aria-current="page"' : '' ?> data-tip="<?= e($label($item)) ?>">
            <?= icon($item['icon'], 18) ?>
            <span class="nav-item__label"><?= e($label($item)) ?></span>
            <?php if (isset($item['badge'])): ?><span class="nav-item__badge" data-badge="<?= e($item['badge']) ?>" hidden></span><?php endif; ?>
        </a>
    </li>
<?php };
?>
<aside class="sidebar" id="sidebar" aria-label="Primary">
    <div class="sidebar__brand">
        <a class="brand" href="<?= e(Auth::home()) ?>" aria-label="ITAMS home">
            <span class="brand__logo"><?= icon('cube', 18) ?></span>
            <span class="brand__name">ITAMS</span>
        </a>
    </div>

    <nav class="sidebar__nav" aria-label="<?= e(Auth::roleLabel()) ?> navigation">
        <ul class="nav-list">
        <?php foreach ($items as $item):
            if (empty($item['children'])) { $link($item); continue; }
            $childActive = array_reduce($item['children'], fn ($c, $ch) => $c || $isCurrent($ch['href'], !empty($ch['exact'])), false);
            $gid = 'nav-' . strtolower(preg_replace('/\W+/', '-', $item['label'])); ?>
            <li class="nav-group<?= $childActive ? ' is-open' : '' ?>">
                <button class="nav-item<?= $childActive ? ' is-parent-active' : '' ?>" type="button"
                        aria-expanded="<?= $childActive ? 'true' : 'false' ?>" aria-controls="<?= e($gid) ?>"
                        data-nav-toggle data-tip="<?= e($item['label']) ?>">
                    <?= icon($item['icon'], 18) ?>
                    <span class="nav-item__label"><?= e($item['label']) ?></span>
                    <?= icon('chevron-down', 16, 'nav-item__chevron') ?>
                </button>
                <ul class="nav-sub" id="<?= e($gid) ?>" data-flyout-title="<?= e($item['label']) ?>">
                    <?php foreach ($item['children'] as $child):
                        $on = $isCurrent($child['href'], !empty($child['exact'])); ?>
                        <li><a class="nav-sub__link<?= $on ? ' is-active' : '' ?>" href="<?= e($prefix . $child['href']) ?>"<?= $on ? ' aria-current="page"' : '' ?>><?= e($label($child)) ?><?php if (isset($child['badge'])): ?><span class="nav-sub__badge" data-badge="<?= e($child['badge']) ?>" hidden></span><?php endif; ?></a></li>
                    <?php endforeach; ?>
                </ul>
            </li>
        <?php endforeach; ?>
        </ul>
    </nav>

    <ul class="nav-list nav-list--bottom">
        <?php foreach ($bottom as $item) { $link($item); } ?>
        <li class="nav-item--collapse">
            <button class="nav-item" type="button" data-sidebar-collapse data-tip="Collapse sidebar" aria-label="Collapse sidebar">
                <?= icon('panel', 18) ?>
                <span class="nav-item__label">Collapse</span>
            </button>
        </li>
    </ul>
</aside>
