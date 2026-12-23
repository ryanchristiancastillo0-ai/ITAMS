import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, can } from '../../../core/page.js';
import { getTransfer, approveTransfer, rejectTransfer, cancelTransfer, completeTransfer } from '../../../services/transferService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { panel, headingFor, toTimeline, link, detailGrid, fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

const tone = (s) => (s === 'Pending' ? 'warning' : s === 'Approved' ? 'success' : undefined);

export async function mount(root, { args, ctx }) {
    const admin = can(ctx, 'assignments.transfer');
    async function render() {
        const d = await getTransfer(args.id);
        headingFor({ parentHref: '/transfers', parentLabel: 'Transfers', title: d ? d.row.id : 'Transfer not found', doc: d ? d.row.id : 'Transfer not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No transfer ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/transfers', text: 'Back to Transfers' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, t = d.transfer, isLoc = r.type === 'Location';
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };
        const ask = (title, intro, confirmLabel, run, done) => again(() => reasonDialog({ title, intro, confirmLabel, run }), done);
        const finish = isLoc ? 'Confirm receipt' : 'Complete handover';

        const actions = [];
        if (r.open) {
            actions.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => ask('Cancel ' + r.id + '?', 'The equipment stays where it is.', 'Cancel transfer', (n) => cancelTransfer(r.id, n), r.id + ' cancelled.') }, 'Cancel'));
            if (r.rawStatus === 'Pending' && admin) {
                actions.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => ask('Reject ' + r.id + '?', 'The requester is told why it was declined.', 'Reject transfer', (n) => rejectTransfer(r.id, n), r.id + ' rejected.') }, 'Reject'));
                actions.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => approveTransfer(r.id).then(() => true), r.id + ' approved.') }, icon('check', 16), 'Approve'));
            }
            if (r.rawStatus === 'Approved') {
                actions.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
                    if (!(await confirmDialog({ title: finish + ' for ' + r.id + '?', message: isLoc ? r.tag + ' will be recorded at ' + r.to + '.' : 'The assignment for ' + r.from + ' ends and ' + r.to + ' becomes the holder of ' + r.tag + '.', confirmLabel: finish }))) { return; }
                    again(() => completeTransfer(r.id).then(() => true), r.id + ' completed.');
                } }, icon('check', 16), finish));
            }
        }
        setHeaderActions(...actions);

        const route = h('div', { class: 'route' },
            h('div', { class: 'route__end' }, h('span', { class: 'route__label', text: 'From' }), h('span', { class: 'route__value', text: r.from })),
            h('span', { class: 'route__arrow' }, icon('arrow-right', 20)),
            h('div', { class: 'route__end' }, h('span', { class: 'route__label', text: 'To' }), h('span', { class: 'route__value', text: r.to })));

        const overview = detailGrid(
            panel('Transfer', details([
                ['Reference', h('span', { class: 'mono', text: r.id })], ['Type', isLoc ? 'Move to another location' : 'Hand over to another holder'], ['Status', badge(r.status, tone(r.status))], ['Reason', t.reason],
                ['Requested by', r.requestedBy], ['Requested on', fmtDate(t.requestedAt)], ['Expected by', t.expectedDate ? fmtDate(t.expectedDate) + (r.late ? ' · past due' : '') : null], ['Completed on', t.completedAt ? fmtDate(t.completedAt) : null],
            ])),
            panel('Route', h('div', { class: 'page-body' }, route, !isLoc && d.toContact ? h('p', { class: 'page-note', text: 'Contact person for the shared department: ' + d.toContact }) : null,
                !isLoc && d.newAssignmentId ? h('p', { class: 'page-note' }, 'New assignment: ', link(maskedHref('/assignments', d.newAssignmentId), d.newAssignmentId)) : null,
                !isLoc && t.assignmentId ? h('p', { class: 'page-note' }, 'Current assignment: ', link(maskedHref('/assignments', t.assignmentId), t.assignmentId)) : null)),
            panel('Equipment', equipmentDetail(d.product, [
                ['Asset', link(maskedHref('/inventory/assets', r.tag), r.tag)], ['Product model', d.product.name], ['Serial number', h('span', { class: 'mono', text: r.serial || '—' })], ['Asset status', badge(d.assetStatus)], ['Current location', d.currentLocation],
            ])));

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(r.status, tone(r.status)),
                h('span', { class: 'asset-head__meta', text: r.equipment + ' · ' + r.tag + ' · ' + r.from + ' → ' + r.to }),
            ],
            notices: [
                r.rawStatus === 'Pending' && !admin ? h('div', { class: 'callout' }, icon('info', 16), h('div', { text: 'This transfer is waiting for an administrator to approve it.' })) : null,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                activity: timeline(toTimeline(t.events)),
            },
        });
    }
    await render();
}
