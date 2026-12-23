<?php
/** Reusable primary action button. @var string $url @var string $label */
?>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 18px;">
    <tr>
        <td class="email-button-cell" align="center" bgcolor="#2563d9" style="border-radius:10px;background-color:#2563d9;">
            <a class="email-button-link" href="<?= e($url) ?>" target="_blank" rel="noopener"
               style="display:inline-block;padding:13px 26px;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;"><?= e($label) ?></a>
        </td>
    </tr>
</table>
