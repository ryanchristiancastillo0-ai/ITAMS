import { h } from './dom.js';

const TONES = {
    Available: 'success', 'In Stock': 'success', Approved: 'success', Active: 'success', Passed: 'success',
    Assigned: 'indigo', Completed: 'indigo', 'In Progress': 'indigo',
    'On Hold': 'warning', Pending: 'warning', 'Low Stock': 'warning', 'Waiting for Stock': 'warning',
    'Under Repair': 'orange', Blocked: 'orange',
    Lost: 'danger', 'Out of Stock': 'danger', Rejected: 'danger', Failed: 'danger',
    Retired: 'neutral', Cancelled: 'neutral', Inactive: 'neutral',
    Overdue: 'danger', Fulfilled: 'success', Cleared: 'success', 'Ready for approval': 'success', Done: 'success', 'No active clearance': 'neutral', Administrator: 'indigo', 'IT Staff': 'indigo', Employee: 'neutral', Open: 'warning', Proposed: 'warning', Requested: 'warning', 'Awaiting Parts': 'orange', Resolved: 'success', Closed: 'neutral', Unrepairable: 'danger',
    Critical: 'danger', High: 'orange', Medium: 'warning', Low: 'neutral', 'Expiring soon': 'warning', Expired: 'neutral', 'In Transit': 'indigo', Returned: 'neutral', Transferred: 'neutral', Issued: 'success', Received: 'success',
};

/** Status badge: colour plus a text label (never colour-only). */
export function badge(status, tone) {
    return h('span', { class: 'badge-status badge-status--' + (tone || TONES[status] || 'neutral') }, h('span', { class: 'badge-status__dot' }), status);
}

/** Label/value pairs. A null/empty value renders as an em dash. */
export function details(pairs) {
    const dl = h('dl', { class: 'detail-list' });
    pairs.forEach(([k, v]) => dl.append(h('dt', { text: k }), h('dd', {}, v === null || v === undefined || v === '' ? '—' : v)));
    return dl;
}

/** Chronological activity list; items: [{ date, title, detail }] (newest first). */
export function timeline(items) {
    return h('ol', { class: 'timeline' }, items.map((i) => h('li', { class: 'timeline__item' },
        h('span', { class: 'timeline__dot', 'aria-hidden': 'true' }),
        h('div', {}, h('div', { class: 'timeline__title', text: i.title }), i.detail ? h('div', { class: 'timeline__detail', text: i.detail }) : null,
            h('time', { class: 'timeline__date', datetime: i.date, text: fmtDate(i.date) })))));
}

/**
 * Reusable empty state. `icon` is a Bootstrap Icons name without the "bi-" prefix (default "inbox").
 * Used by data tables and detail pages; PHP equivalent: app/Views/components/empty-state.php.
 */
export function emptyState({ title, text, action, icon: glyph = 'inbox' }) {
    const name = /^[a-z0-9-]+$/.test(glyph) ? glyph : 'inbox';
    return h('div', { class: 'empty-state' },
        h('span', { class: 'empty-state__icon', 'aria-hidden': 'true' }, h('i', { class: 'bi bi-' + name })),
        h('h2', { class: 'empty-state__title', text: title }),
        text ? h('p', { class: 'empty-state__text', text }) : null,
        action || null);
}

export function errorState(message) {
    return h('div', { class: 'empty-state', role: 'alert' },
        h('span', { class: 'empty-state__icon empty-state__icon--danger', 'aria-hidden': 'true' }, h('i', { class: 'bi bi-exclamation-triangle' })),
        h('h2', { class: 'empty-state__title', text: 'Something went wrong' }),
        h('p', { class: 'empty-state__text', text: message || 'We couldn’t load this page. Please refresh and try again.' }));
}

export const fmtDate = (iso) => {
    if (!iso) { return '—'; }
    return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
};
export const fmtPeso = (n) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "1 box", "3 boxes", "2 pieces", "5 units": unit names are stored singular. */
export function plural(n, unit) {
    const u = unit.toLowerCase();
    if (n === 1) { return u; }
    if (/(s|x|ch|sh)$/.test(u)) { return u + 'es'; }
    if (/[^aeiou]y$/.test(u)) { return u.slice(0, -1) + 'ies'; }
    return u + 's';
}
