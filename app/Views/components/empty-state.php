<?php
/**
 * Empty state panel content (same markup as emptyState() in public/assets/js/core/ui.js).
 *
 * @var string $title
 * @var string $text (optional)
 * @var string $actionHref (optional) link target for the primary action
 * @var string $actionLabel (optional) link text for the primary action
 * @var string $icon (optional) Bootstrap Icons name without the "bi-" prefix (default "inbox")
 */
$bi = preg_replace('/[^a-z0-9-]/', '', strtolower((string) ($icon ?? 'inbox')));
if ($bi === '' || $bi === null) { $bi = 'inbox'; }
?>
<div class="empty-state">
    <span class="empty-state__icon" aria-hidden="true"><i class="bi bi-<?= e($bi) ?>"></i></span>
    <h2 class="empty-state__title"><?= e($title) ?></h2>
    <?php if (!empty($text)): ?><p class="empty-state__text"><?= e($text) ?></p><?php endif; ?>
    <?php if (!empty($actionHref)): ?><a class="btn btn-primary" href="<?= e($actionHref) ?>"><?= e($actionLabel ?? '') ?></a><?php endif; ?>
</div>
