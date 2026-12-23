import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, can } from '../../../core/page.js';
import { getReturn, rejectReturn, cancelReturn } from '../../../services/returnService.js';
import { openCompleteReturn, reasonDialog } from '../components/transaction-dialogs.js';
import { panel, headingFor, toTimeline, link, detailGrid, fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

export async function mount(root, { args, ctx }) {
    async function render() {
        const d = await getReturn(args.id);
        headingFor({ parentHref: '/returns', parentLabel: 'Returns', title: d ? d.row.id : 'Return not found', doc: d ? d.row.id : 'Return not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No return ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/returns', text: 'Back to Returns' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, x = d.ret, ins = x.inspection;
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };
        const ask = (title, intro, confirmLabel, run, done) => again(() => reasonDialog({ title, intro, confirmLabel, run }), done);

        setHeaderActions(...(r.open ? [
            h('button', { type: 'button', class: 'btn btn-light', onclick: () => ask('Cancel ' + r.id + '?', 'The equipment stays with ' + r.holder + '.', 'Cancel return', (n) => cancelReturn(r.id, n), r.id + ' cancelled.') }, 'Cancel'),
            can(ctx, 'returns.process') ? h('button', { type: 'button', class: 'btn btn-light', onclick: () => ask('Reject ' + r.id + '?', 'Explain why the equipment is not being taken back.', 'Reject return', (n) => rejectReturn(r.id, n), r.id + ' rejected.') }, 'Reject') : null,
            h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => openCompleteReturn(d), r.id + ' completed. Asset updated.') }, icon('check', 16), 'Receive and inspect'),
        ] : []));

        const overview = detailGrid(
            panel('Return request', details([
                ['Reference', h('span', { class: 'mono', text: r.id })], ['Status', badge(r.status)], ['Reason', x.reason], ['Source', x.source], ['Requested by', r.requestedBy], ['Requested on', fmtDate(x.requestedAt)], ['Notes', x.notes],
            ])),
            panel('Assignment and equipment', equipmentDetail(d.product, [
                ['Assignment', link(maskedHref('/assignments', x.assignmentId), x.assignmentId)], ['Returned by', r.holder + (r.holderType === 'department' ? ' (shared department)' : '')],
                ['Asset', link(maskedHref('/inventory/assets', r.tag), r.tag)], ['Product model', d.product.name], ['Serial number', h('span', { class: 'mono', text: r.serial || '—' })],
                ['Asset status now', badge(d.asset.status)], ['Current location', d.location], ['Data-bearing device', d.dataBearing ? 'Yes · data must be removed before reuse' : 'No'],
            ])),
            ins ? panel('Inspection result', details([
                ['Received on', fmtDate(x.receivedAt)], ['Received by', d.receivedBy], ['Condition', ins.condition], ['Accessories returned', ins.accessoriesComplete ? 'Complete' : 'Incomplete'],
                ['Data removed', ins.dataWiped === null ? 'Not applicable' : ins.dataWiped ? 'Yes' : 'No'], ['Outcome', x.outcome], ['Stored at', d.returnLocation], ['Notes', ins.notes],
            ])) : panel('Inspection', r.open
                ? h('p', { class: 'text-muted mb-0', text: 'Waiting for the equipment to be handed over. Use “Receive and inspect” to record its condition and complete the return.' })
                : h('p', { class: 'text-muted mb-0', text: 'This return was closed without an inspection.' })));

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(r.status),
                h('span', { class: 'asset-head__meta', text: r.equipment + ' · ' + r.tag + ' · ' + r.holder }),
            ],
            notices: [
                r.open && d.dataBearing ? h('div', { class: 'callout' }, icon('info', 16), h('div', { text: 'This device can store data. Confirm secure data removal when you receive it, otherwise it must be held for data removal.' })) : null,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                activity: timeline(toTimeline(x.events)),
            },
        });
    }
    await render();
}
