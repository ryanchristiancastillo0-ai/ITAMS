<?php /** Audit logs (read-only). Table and date filtering are driven by public/assets/js/pages/admin/audit-logs.js. */ ?>
<div class="date-range" aria-label="Date range filter">
    <div class="date-range__field">
        <label class="date-range__label" for="aud-from">From</label>
        <input id="aud-from" type="date" class="form-control date-range__input">
    </div>
    <div class="date-range__sep" aria-hidden="true"></div>
    <div class="date-range__field">
        <label class="date-range__label" for="aud-to">To</label>
        <input id="aud-to" type="date" class="form-control date-range__input">
    </div>
    <p class="date-range__note">Entries are read-only and cannot be edited or deleted.</p>
</div>
<section class="panel tx-table" aria-label="Audit entries" data-slot="table"></section>
