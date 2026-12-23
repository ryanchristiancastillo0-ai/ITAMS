<?php /** Notifications for the signed-in person. The list, filters and selection are driven by public/assets/js/pages/shared/account/notifications.js. */ ?>
<div class="visually-hidden" role="status" aria-live="polite" data-slot="live"></div>
<div class="quick-actions" role="group" aria-label="Filter notifications" data-slot="chips"></div>
<div class="dt-bulk" role="region" aria-label="Bulk actions for selected notifications" hidden data-slot="bar">
    <div class="dt-bulk__info"><strong class="dt-bulk__count"></strong></div>
    <div class="dt-bulk__actions">
        <button type="button" class="btn btn-light btn-sm" data-action="read">Mark as read</button>
        <button type="button" class="btn btn-light btn-sm" data-action="unread">Mark as unread</button>
        <button type="button" class="btn btn-link btn-sm dt-bulk__clear" data-action="clear">Clear selection</button>
    </div>
</div>
<div class="panel" data-slot="list"></div>
