import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate } from '../../../core/ui.js';
import { setHeaderActions } from '../../../core/page.js';
import { getRequest, approveRequest, rejectRequest } from '../../../services/requestService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { fulfilRequest } from '../components/request-actions.js';
import { panel, headingFor, toTimeline, link, detailGrid, fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { avatarForEmployee } from '../../../core/avatar.js';
import { employeeHref, canonicalizeUrlId } from '../../../core/idMask.js';

export async function mount(root, { args, ctx }) {
    async function render() {
        const d = await getRequest(args.id);
        headingFor({ parentHref: '/requests', parentLabel: 'Requests', title: d ? d.row.id : 'Request not found', doc: d ? d.row.id : 'Request not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No request ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/requests', text: 'Back to Requests' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, own = r.requesterId === ctx.user.id;
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(typeof msg === 'function' ? msg(out) : msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };
        const acts = [];
        if (r.status === 'Pending' && !own) {
            acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => reasonDialog({ title: 'Reject ' + r.id + '?', intro: 'The requester will see this reason.', confirmLabel: 'Reject', run: (n) => rejectRequest(r.id, n) }), r.id + ' rejected.') }, 'Reject'));
            acts.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => approveRequest(r.id), (st) => r.id + ' is now ' + st.toLowerCase() + '.') }, icon('check', 16), 'Approve'));
        }
        if (['Approved', 'Waiting for Stock'].includes(r.status)) { acts.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => fulfilRequest(r), (id) => r.id + ' fulfilled (' + id + ').') }, r.kind === 'Equipment' ? 'Assign equipment' : 'Issue supplies')); }
        setHeaderActions(...acts);

        const overview = detailGrid(
            panel('Request', details([['Reference', h('span', { class: 'mono', text: r.id })], ['Status', badge(r.status)], ['Requested by', h('span', { class: 'person-inline' }, avatarForEmployee(r.requesterId, { size: 'sm' }), link(employeeHref(r.requesterId), r.requester, false))], ['Department', r.department], ['Submitted', fmtDate(r.createdAt)], ['Needed by', fmtDate(r.neededBy)],
                ['Decided by', r.decidedBy || null], ['Decision note', r.decisionNote || null], ['Fulfilled by', d.fulfilmentHref ? link(d.fulfilmentHref, r.fulfilment.ref) : null]])),
            panel('What was asked for', equipmentDetail(d.product, [['Item', r.product], ['Type', r.kind], ['Category', r.category], ['Quantity', r.qty + ' ' + r.unit], ['Available now', r.available + (r.available < r.qty ? ' (not enough)' : '')], ['Business reason', r.justification], ['Notes', r.notes || null]])));
        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(r.status),
                h('span', { class: 'asset-head__meta', text: r.requester + ' · ' + r.qty + ' × ' + r.product }),
            ],
            notices: [
                r.status === 'Pending' && own ? h('div', { class: 'callout' }, icon('info', 16), h('div', { text: 'This is your own request, so someone else must decide it.' })) : null,
                r.status === 'Waiting for Stock' ? h('div', { class: 'callout' }, icon('alert', 16), h('div', { text: 'Not enough stock when this was approved. Receive stock, then fulfil the request.' })) : null,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                activity: timeline(toTimeline(d.events)),
            },
        });
    }
    await render();
}
