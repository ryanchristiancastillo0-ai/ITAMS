<?php
/** @var string $heading @var string $subtitle (optional) @var string $actions (trusted HTML) @var string $trail (optional parent section) */
?>
<div class="page-heading">
    <div>
        <?php if (!empty($trail)): ?><p class="page-heading__sub mb-0"><?= e($trail) ?></p><?php endif; ?>
        <h1 class="page-heading__title"><?= e($heading) ?></h1>
        <?php if (!empty($subtitle)): ?><p class="page-heading__sub"><?= e($subtitle) ?></p><?php endif; ?>
    </div>
    <?php if (!empty($actions)): ?><div class="page-heading__actions"><?= $actions ?></div><?php endif; ?>
</div>
