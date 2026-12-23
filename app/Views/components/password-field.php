<?php /** @var string $id @var string $label @var string $autocomplete @var ?string $placeholder */ $placeholder ??= ''; ?>
<div class="auth-field">
    <label class="auth-label" for="<?= e($id) ?>"><?= e($label) ?></label>
    <div class="auth-input-wrap">
        <input class="auth-input auth-input--toggle" type="password" id="<?= e($id) ?>" name="<?= e($id) ?>" autocomplete="<?= e($autocomplete) ?>"<?= $placeholder !== '' ? ' placeholder="' . e($placeholder) . '"' : '' ?> required>
        <button class="auth-toggle" type="button" data-toggle-password="<?= e($id) ?>" aria-label="Show password" aria-pressed="false">
            <span data-eye-on><?= icon('eye', 18) ?></span>
            <span data-eye-off hidden><?= icon('eye-off', 18) ?></span>
        </button>
    </div>
</div>
