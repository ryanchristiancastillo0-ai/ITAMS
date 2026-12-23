<?php
/** @var string $title @var string $content @var string $appUrl @var string $preheader */
$preheader = $preheader ?? '';
$baseUrl = $appUrl !== '' ? rtrim($appUrl, '/') : '';
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <title><?= e($title) ?></title>
    <style>
        html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; }
        * { -ms-text-size-adjust: 100%; -webkit-text-size-adjust: 100%; }
        table { border-collapse: collapse; mso-table-lspace: 0; mso-table-rspace: 0; }
        img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
        a { text-decoration: none; }
        @media (max-width: 600px) {
            .email-container { width: 100% !important; }
            .email-px { padding-left: 22px !important; padding-right: 22px !important; }
            .email-title { font-size: 21px !important; }
        }
        /* Matches the ITAMS dark theme tokens (public/assets/css/tokens.css) where the email client supports it. */
        @media (prefers-color-scheme: dark) {
            .email-body { background-color: #0f141b !important; }
            .email-card { background-color: #171d26 !important; border-color: #303b4b !important; }
            .email-header { border-bottom-color: #252f3d !important; }
            .email-title { color: #f1f5f9 !important; }
            .email-text { color: #a5b1c2 !important; }
            .email-strong { color: #f1f5f9 !important; }
            .email-muted { color: #8b98ab !important; }
            .email-footer { background-color: #1e2632 !important; border-top-color: #252f3d !important; color: #8b98ab !important; }
            .email-link { color: #93c5fd !important; }
            .email-button-cell { background-color: #60a5fa !important; }
            .email-button-link { color: #0b1220 !important; }
            .email-note { background-color: #182a44 !important; border-color: #2c4a78 !important; }
            .email-note-title { color: #93c5fd !important; }
            .email-note-text { color: #a5b1c2 !important; }
            .email-fallback { background-color: #1e2632 !important; border-color: #303b4b !important; color: #a5b1c2 !important; }
            .email-cell-label { background-color: #1e2632 !important; color: #a5b1c2 !important; border-color: #252f3d !important; }
            .email-cell-value { color: #f1f5f9 !important; border-color: #252f3d !important; }
        }
    </style>
</head>
<body class="email-body" style="margin:0;padding:0;background-color:#f6f8fa;color:#515866;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<?php if ($preheader !== ''): ?>
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:#f6f8fa;"><?= e($preheader) ?></div>
<?php endif; ?>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-body" style="background-color:#f6f8fa;padding:28px 12px;">
    <tr>
        <td align="center">
            <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="email-container email-card" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e4e8ed;border-radius:14px;overflow:hidden;box-shadow:0 8px 24px rgba(23,26,33,0.06);">
                <tr>
                    <td class="email-header email-px" style="padding:20px 30px;border-bottom:1px solid #eef0f3;">
                        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                            <tr>
                                <td style="padding-right:11px;vertical-align:middle;">
                                    <!-- CSS-only brand tile: no remote image dependency, so it never shows a broken/blocked logo. -->
                                    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                                        <td width="36" height="36" align="center" valign="middle" bgcolor="#2563d9" style="width:36px;height:36px;border-radius:9px;background-color:#2563d9;color:#ffffff;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;font-weight:700;letter-spacing:0.02em;line-height:36px;text-align:center;">IT</td>
                                    </tr></table>
                                </td>
                                <td style="vertical-align:middle;">
                                    <a href="<?= e($baseUrl !== '' ? $baseUrl : '#') ?>" class="email-link" style="text-decoration:none;">
                                        <span class="email-strong" style="display:block;font-size:16px;font-weight:700;letter-spacing:-0.01em;line-height:1.2;color:#171a21;">ITAMS</span>
                                        <span class="email-muted" style="display:block;font-size:11.5px;line-height:1.35;color:#677181;">IT Asset Management System</span>
                                    </a>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
                <tr>
                    <td class="email-px" style="padding:28px 30px 30px;">
                        <h1 class="email-title" style="margin:0 0 14px;font-size:22px;line-height:1.3;font-weight:700;letter-spacing:-0.01em;color:#171a21;"><?= e($title) ?></h1>
                        <?= $content ?>
                    </td>
                </tr>
                <tr>
                    <td class="email-footer email-px" style="padding:18px 30px;background-color:#f8fafc;border-top:1px solid #eef0f3;color:#677181;font-size:12px;line-height:1.55;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                        This is an automated message from ITAMS. Please do not reply to this email.
                        <?php if ($baseUrl !== ''): ?>
                            <br><a class="email-link" href="<?= e($baseUrl) ?>" style="color:#2563d9;text-decoration:none;font-weight:600;">Open ITAMS</a>
                        <?php endif; ?>
                    </td>
                </tr>
            </table>
        </td>
    </tr>
</table>
</body>
</html>
