<?php
/** Reusable info/warning callout box. @var string $noteTitle @var string $noteText */
?>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
        <td class="email-note" style="padding:14px 16px;border:1px solid #c9dcfb;border-radius:10px;background-color:#f2f7ff;">
            <p class="email-note-title" style="margin:0 0 4px;font-size:13px;font-weight:700;line-height:1.4;color:#2459b8;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"><?= e($noteTitle) ?></p>
            <p class="email-note-text" style="margin:0;font-size:13px;line-height:1.55;color:#515866;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"><?= e($noteText) ?></p>
        </td>
    </tr>
</table>
