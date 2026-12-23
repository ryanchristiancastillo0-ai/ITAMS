<?php
/** @var array<string,mixed> $data @var string $appUrl */
$name = is_string($data['recipient_name'] ?? null) && $data['recipient_name'] !== '' ? $data['recipient_name'] : 'there';
$mode = is_string($data['mode'] ?? null) ? $data['mode'] : 'sandbox';
$sentAt = is_string($data['sent_at'] ?? null) ? $data['sent_at'] : '';
?>
<p class="email-text" style="margin:0 0 12px;font-size:15px;line-height:1.65;color:#515866;">
    Hi <span class="email-strong" style="font-weight:600;color:#171a21;"><?= e($name) ?></span>,
</p>
<p class="email-text" style="margin:0 0 12px;font-size:15px;line-height:1.65;color:#515866;">
    This is a test email from ITAMS to confirm the Brevo transactional email integration is configured correctly.
    No action is required.
</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;border-collapse:collapse;font-size:13px;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <tr>
        <td class="email-cell-label" style="padding:9px 12px;border:1px solid #eef0f3;background-color:#f8fafc;width:140px;font-weight:600;color:#515866;">Delivery mode</td>
        <td class="email-cell-value" style="padding:9px 12px;border:1px solid #eef0f3;color:#171a21;"><?= e($mode) ?></td>
    </tr>
    <?php if ($sentAt !== ''): ?>
    <tr>
        <td class="email-cell-label" style="padding:9px 12px;border:1px solid #eef0f3;background-color:#f8fafc;font-weight:600;color:#515866;">Generated at</td>
        <td class="email-cell-value" style="padding:9px 12px;border:1px solid #eef0f3;color:#171a21;"><?= e($sentAt) ?></td>
    </tr>
    <?php endif; ?>
</table>
<?php
$noteTitle = 'What happens next?';
$noteText = 'If you received this unexpectedly, contact your IT administrator. No changes were made to your account.';
require __DIR__ . '/partials/note.php';
?>
