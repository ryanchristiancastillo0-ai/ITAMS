<?php
/** @var array<string,mixed> $data @var string $appUrl */
$name = trim((string) ($data['recipient_name'] ?? '')) ?: 'there';
$email = trim((string) ($data['recipient_email'] ?? ''));
$url = trim((string) ($data['reset_url'] ?? ''));
$minutes = max(1, (int) ($data['expires_minutes'] ?? 60));
?>
<p class="email-text" style="margin:0 0 12px;font-size:15px;line-height:1.65;color:#515866;">
    Hi <span class="email-strong" style="font-weight:600;color:#171a21;"><?= e($name) ?></span>,
</p>
<p class="email-text" style="margin:0 0 12px;font-size:15px;line-height:1.65;color:#515866;">
    We received a request to reset the password for your ITAMS account<?php if ($email !== ''): ?>
    associated with <span class="email-strong" style="font-weight:600;color:#171a21;"><?= e($email) ?></span><?php endif; ?>.
</p>
<p class="email-text" style="margin:0 0 4px;font-size:15px;line-height:1.65;color:#515866;">
    Click the button below to choose a new password. This link can be used once and expires in
    <span class="email-strong" style="font-weight:600;color:#171a21;"><?= e((string) $minutes) ?> minutes</span>.
</p>
<?php
$label = 'Reset password';
require __DIR__ . '/partials/button.php';
?>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
        <td class="email-fallback" style="padding:12px 14px;border:1px solid #e4e8ed;border-radius:10px;background-color:#f8fafc;font-size:12.5px;line-height:1.55;color:#677181;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
            <span class="email-muted" style="color:#677181;">If the button doesn't work, copy and paste this link into your browser:</span><br>
            <a class="email-link" href="<?= e($url) ?>" target="_blank" rel="noopener" style="color:#2563d9;text-decoration:none;word-break:break-all;"><?= e($url) ?></a>
        </td>
    </tr>
</table>
<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
<?php
$noteTitle = "Didn't request this?";
$noteText = 'If you did not request a password reset, you can safely ignore this email. Your password will not change until the link above is used.';
require __DIR__ . '/partials/note.php';
?>
