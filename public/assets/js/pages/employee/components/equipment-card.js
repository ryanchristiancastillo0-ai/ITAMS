import { h } from '../../../core/dom.js';
import { badge, fmtDate } from '../../../core/ui.js';
import { productImageForAsset } from '../../../core/productImage.js';

/**
 * One personally assigned item. handlers: { details, acknowledge, dispute, requestReturn, reportIssue } (omit any to hide that action).
 * Shows only what the holder needs: no costs, suppliers or other people.
 */
export function equipmentCard(a, handlers = {}) {
    const needsAck = a.active && !a.acknowledged && !a.disputed;
    const status = a.overdue ? badge('Overdue') : a.disputed ? badge('Disputed', 'warning') : a.acknowledged ? badge('Acknowledged', 'success') : badge('Please acknowledge', 'warning');
    const btn = (label, fn, cls = 'btn-light') => (fn ? h('button', { type: 'button', class: 'btn ' + cls, text: label, onclick: () => fn(a) }) : null);
    return h('article', { class: 'equip-card' + (needsAck || a.overdue ? ' is-attention' : ''), 'aria-label': a.name },
        h('div', { class: 'equip-card__head' }, productImageForAsset(a.tag, { size: 'md' }), h('div', {}, h('h3', { class: 'equip-card__name', text: a.name }), h('span', { class: 'equip-card__tag mono', text: a.tag }))),
        status,
        h('dl', { class: 'equip-card__meta' },
            h('dt', { text: 'Assigned' }), h('dd', { text: fmtDate(a.active ? a.startDate : a.startDate) }),
            h('dt', { text: a.active ? 'Return by' : 'Returned' }), h('dd', { text: a.active ? (a.expectedReturn ? fmtDate(a.expectedReturn) : 'No return date') : a.endDate ? fmtDate(a.endDate) : '—' }),
            h('dt', { text: 'Condition' }), h('dd', { text: a.condition || '—' })),
        a.returnId ? badge('Return requested', 'indigo') : null,
        a.openIssues ? badge(a.openIssues + ' open issue' + (a.openIssues === 1 ? '' : 's'), 'warning') : null,
        h('div', { class: 'equip-card__actions' },
            btn('Details', handlers.details),
            needsAck ? btn('Acknowledge', handlers.acknowledge, 'btn-primary') : null,
            needsAck ? btn('Dispute', handlers.dispute) : null,
            a.active && !a.returnId ? btn('Request return', handlers.requestReturn) : null,
            a.active ? btn('Report issue', handlers.reportIssue) : null));
}
