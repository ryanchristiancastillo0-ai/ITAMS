import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate, fmtPeso } from '../../../core/ui.js';
import { setHeaderActions, can } from '../../../core/page.js';
import { getRetirement, approveRetirement, rejectRetirement, cancelRetirement } from '../../../services/retirementService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { openCompleteRetirement } from '../components/maintenance-dialogs.js';
import { panel, headingFor, toTimeline, link, detailGrid, fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

export async function mount(root, { args, ctx }) {
    const admin = can(ctx, 'retirement.approve');
    async function render() {
        const d = await getRetirement(args.id);
        headingFor({ parentHref: '/maintenance/retirement', parentLabel: 'Retirement', title: d ? d.row.id : 'Retirement not found', doc: d ? d.row.id : 'Retirement not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No retirement ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/maintenance/retirement', text: 'Back to Retirement' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, x = d.retirement;
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };
        const ask = (title, intro, confirmLabel, run, done) => again(() => reasonDialog({ title, intro, confirmLabel, run }), done);

        const acts = [];
        if (r.open) {
            acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => ask('Cancel ' + r.id + '?', 'The equipment stays in service.', 'Cancel retirement', (n) => cancelRetirement(r.id, n), r.id + ' cancelled.') }, 'Cancel'));
            if (r.status === 'Proposed' && admin) {
                acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => ask('Reject ' + r.id + '?', 'The equipment stays in service.', 'Reject', (n) => rejectRetirement(r.id, n), r.id + ' rejected.') }, 'Reject'));
                acts.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => approveRetirement(r.id).then(() => true), r.id + ' approved.') }, icon('check', 16), 'Approve'));
            }
            if (r.status === 'Approved') { acts.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => openCompleteRetirement(d), r.tag + ' retired.') }, icon('check', 16), 'Complete retirement')); }
        }
        setHeaderActions(...acts);

        const overview = detailGrid(
            panel('Retirement', details([
                ['Reference', h('span', { class: 'mono', text: r.id })], ['Status', badge(r.status)], ['Reason', x.reason], ['Disposal method', x.method], ['Proposed by', r.proposedBy], ['Proposed on', fmtDate(x.proposedAt)],
                ['Approved by', d.approvedBy || null], ['Approved on', x.approvedAt ? fmtDate(x.approvedAt) : null], ['Completed on', x.completedAt ? fmtDate(x.completedAt) : null], ['Notes', x.notes || null],
            ])),
            panel('Equipment', equipmentDetail(d.product, [
                ['Asset', link(maskedHref('/inventory/assets', r.tag), r.tag)], ['Product model', d.product.name], ['Serial number', h('span', { class: 'mono', text: r.serial || '—' })], ['Asset status', badge(d.asset.status)],
                ['Purchased', fmtDate(d.asset.purchaseDate) + ' · ' + r.ageYears + ' years old'], ['Purchase cost', fmtPeso(d.cost)], ['Book value', h('strong', { text: fmtPeso(r.bookValue) })], ['Last location', d.location],
            ])),
            panel('Data and disposal', details([
                ['Data-bearing device', r.dataBearing ? 'Yes' : 'No'],
                ['Data removal', !r.dataBearing ? 'Not applicable' : r.dataWiped ? 'Confirmed' : 'Required before completion'], ['Certificate / ticket', x.certificateRef || null],
            ])));

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(r.status),
                h('span', { class: 'asset-head__meta', text: r.equipment + ' · ' + r.tag + ' · ' + x.method }),
            ],
            notices: [
                r.open && r.dataBearing ? h('div', { class: 'callout' }, icon('alert', 16), h('div', { text: 'This device can store data. Secure data removal must be confirmed before the retirement can be completed.' })) : null,
                r.status === 'Proposed' && !admin ? h('div', { class: 'callout' }, icon('info', 16), h('div', { text: 'Waiting for an administrator to approve this retirement.' })) : null,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                activity: timeline(toTimeline(x.events)),
            },
        });
    }
    await render();
}
