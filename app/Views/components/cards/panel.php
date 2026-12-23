<?php
/**
 * A titled panel whose body is filled by JavaScript with fillPanel() (public/assets/js/pages/shared/components/ui-parts.js).
 *
 * @var string $title Heading text
 * @var string $slot Name JavaScript uses to find this panel
 * @var bool $hidden (optional) start hidden; JavaScript shows it when it has something to display
 */
?>
<section class="panel" data-slot="<?= e($slot) ?>"<?= !empty($hidden) ? ' hidden' : '' ?>>
    <div class="panel__head"><h2 class="panel__title"><?= e($title) ?></h2></div>
</section>
