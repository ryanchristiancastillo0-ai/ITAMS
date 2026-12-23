<?php /** @var ?string $error @var ?string $notice @var string $email */ ?>
<h1 class="auth-title">Forgot your password?</h1>
<p class="auth-description">Enter your account email and we'll send you a link to reset your password.</p>

<?php if ($error): ?><div class="auth-alert auth-alert--danger" role="alert"><?= icon('alert', 18) ?><span><?= e($error) ?></span></div><?php endif; ?>
<?php if ($notice): ?><div class="auth-alert auth-alert--info" role="status"><?= icon('clock', 18) ?><span><?= e($notice) ?></span></div><?php endif; ?>

<form method="post" action="/forgot-password" class="auth-form" novalidate>
    <?= csrf_field() ?>
    <div class="auth-field">
        <label class="auth-label" for="email">Email address</label>
        <input class="auth-input" type="email" id="email" name="email" value="<?= e($email) ?>" placeholder="Enter your email address" autocomplete="email" required>
    </div>
    <button class="btn btn-primary auth-submit" type="submit" data-pending-label="Sending…">Send reset link</button>
</form>
<p class="auth-foot"><a class="auth-link" href="/login">Back to sign in</a></p>
