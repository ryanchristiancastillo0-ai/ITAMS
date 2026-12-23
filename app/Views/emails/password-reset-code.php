<?php
/** @var array<string,mixed> $data @var string $appUrl */
$name = trim((string) ($data['recipient_name'] ?? '')) ?: 'there';
$email = trim((string) ($data['recipient_email'] ?? ''));
$code = trim((string) ($data['code'] ?? ''));
$minutes = max(1, (int) ($data['expires_minutes'] ?? 10));
?>
<p class="email-text" style="margin:0 0 12px;font-size:15px;line-height:1.65;color:#515866;">
    Hi <span class="email-strong" style="font-weight:600;color:#171a21;"><?= e($name) ?></span>,
</p>
<p class="email-text" style="margin:0 0 12px;font-size:15px;line-height:1.65;color:#515866;">
    We received a request to reset the password for your ITAMS account<?php if ($email !== ''): ?>
    associated with <span class="email-strong" style="font-weight:600;color:#171a21;"><?= e($email) ?></span><?php endif; ?>.
</p>
<p class="email-text" style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#515866;">
    Use this verification code to continue. It expires in
    <span class="email-strong" style="font-weight:600;color:#171a21;"><?= e((string) $minutes) ?> minutes</span>.
</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;">
    <tr>
        <td align="center" style="padding:18px 16px;border:1px solid #e4e8ed;border-radius:12px;background-color:#f8fafc;">
            <div style="font-size:12px;line-height:1.4;letter-spacing:0.08em;text-transform:uppercase;color:#677181;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;margin-bottom:8px;">Verification code</div>
            <div style="font-size:32px;line-height:1.2;letter-spacing:0.22em;font-weight:700;color:#171a21;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"><?= e($code) ?></div>
        </td>
    </tr>
</table>
<?php
$noteTitle = "Didn't request this?";
$noteText = 'If you did not request a password reset, you can safely ignore this email. Your password will not change unless this code is used.';
require __DIR__ . '/partials/note.php';
?>
