<?php
/**
 * New receiving: a five-step wizard. The frame and the step labels are fixed here; the step contents depend on
 * loaded data and are built by public/assets/js/pages/shared/inventory/receiving-new.js.
 */
$steps = ['Delivery', 'Items', 'Inspection', 'Review', 'Confirm'];
?>
<section class="panel wizard">
    <ol class="stepper" aria-label="Receiving progress">
        <?php foreach ($steps as $i => $label): ?>
        <li class="stepper__step<?= $i === 0 ? ' is-current' : '' ?>"<?= $i === 0 ? ' aria-current="step"' : '' ?>><span class="stepper__dot"><?= $i + 1 ?></span><span class="stepper__label"><?= e($label) ?></span></li>
        <?php endforeach; ?>
    </ol>
    <div class="form-banner" role="alert" hidden></div>
    <div class="wizard__content"></div>
    <div class="wizard__foot"></div>
</section>
