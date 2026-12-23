<?php /** @var ?string $error @var string $email */ ?>
<h1 class="auth-title">Sign in to your account</h1>
<p class="auth-description">Enter your credentials to access ITAMS.</p>

<?php if ($error): ?><div class="auth-alert auth-alert--danger" role="alert"><?= icon('alert', 18) ?><span><?= e($error) ?></span></div><?php endif; ?>

<form method="post" action="/login" class="auth-form" novalidate>
    <?= csrf_field() ?>
    <div class="auth-field">
        <label class="auth-label" for="email">Email address</label>
        <input class="auth-input" type="email" id="email" name="email" value="<?= e($email) ?>" placeholder="Enter your email address" autocomplete="username" required>
    </div>
    <?php View::component('password-field', ['id' => 'password', 'label' => 'Password', 'autocomplete' => 'current-password', 'placeholder' => 'Enter your password']); ?>
    <div class="auth-row"><a class="auth-link" href="/forgot-password">Forgot password?</a></div>
    <button class="btn btn-primary auth-submit" type="submit">Sign in</button>
</form>
<p class="auth-assist">Need access? Contact your IT administrator.</p>

<?php if (demo_mode()): ?>
<section class="auth-demo" aria-labelledby="demo-title">
    <h2 class="auth-demo__title" id="demo-title">Demo accounts (development only)</h2>
    <p class="auth-demo__note">Demonstration only. These fictional identities open each portal; no password is checked.</p>
    <form method="post" action="/login" class="auth-demo__list">
        <?= csrf_field() ?>
        <?php foreach (Auth::roles() as $key => $def): ?>
            <button class="btn btn-light auth-demo__btn" type="submit" name="demo_role" value="<?= e($key) ?>">
                <span><strong><?= e($def['demo']['name']) ?></strong> · <?= e($def['label']) ?></span>
                <span class="auth-demo__sub"><?= e($def['tagline']) ?></span>
            </button>
        <?php endforeach; ?>
    </form>
</section>
<?php endif; ?>
