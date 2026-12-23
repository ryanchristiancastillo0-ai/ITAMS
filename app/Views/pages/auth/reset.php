<?php /** @var ?string $error @var ?string $notice @var bool $done @var string $token */ ?>
<h1 class="auth-title"><?= !empty($done) ? 'Password updated' : 'Reset your password' ?></h1>
<p class="auth-description"><?= !empty($done) ? 'Your new password is active. Sign in to continue.' : 'Choose a new password of at least 8 characters.' ?></p>

<?php if ($error): ?><div class="auth-alert auth-alert--danger" role="alert"><?= icon('alert', 18) ?><span><?= e($error) ?></span></div><?php endif; ?>
<?php if ($notice): ?><div class="auth-alert auth-alert--info" role="status"><?= icon('check', 18) ?><span><?= e($notice) ?></span></div><?php endif; ?>

<?php if (!empty($done)): ?>
    <div class="auth-form">
        <a class="btn btn-primary auth-submit" href="/login">Back to sign in</a>
    </div>
<?php else: ?>
    <form method="post" action="/reset-password" class="auth-form" novalidate>
        <?= csrf_field() ?>
        <input type="hidden" name="token" value="<?= e($token ?? '') ?>">
        <?php View::component('password-field', ['id' => 'password', 'label' => 'New password', 'autocomplete' => 'new-password', 'placeholder' => 'Enter a new password']); ?>
        <?php View::component('password-field', ['id' => 'password_confirmation', 'label' => 'Confirm password', 'autocomplete' => 'new-password', 'placeholder' => 'Re-enter the new password']); ?>
        <button class="btn btn-primary auth-submit" type="submit" data-pending-label="Resetting…"<?= empty($token) ? ' disabled' : '' ?>>Reset password</button>
    </form>
<?php endif; ?>
<p class="auth-foot"><a class="auth-link" href="/login">Back to sign in</a></p>
