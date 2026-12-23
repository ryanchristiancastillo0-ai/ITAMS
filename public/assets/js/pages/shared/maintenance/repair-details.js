import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate, fmtPeso } from '../../../core/ui.js';
import { setHeaderActions } from '../../../core/page.js';
import { getRepair, cancelRepair } from '../../../services/repairService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { openRepairUpdate, openCompleteRepair, openRetirementForm } from '../components/maintenance-dialogs.js';
import { panel, headingFor, toTimeline, link, detailGrid, fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

export async function mount(root, { args }) {
    async function render() {
        const d = await getRepair(args.id);
        headingFor({ parentHref: '/maintenance/repairs', parentLabel: 'Repairs', title: d ? d.row.id : 'Repair not found', doc: d ? d.row.id : 'Repair not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No repair ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/maintenance/repairs', text: 'Back to Repairs' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, x = d.repair;
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(typeof msg === 'function' ? msg(out) : msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };

        setHeaderActions(...(r.open ? [
            h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => reasonDialog({ title: 'Cancel ' + r.id + '?', intro: 'The asset goes back to its previous status.', confirmLabel: 'Cancel repair', run: (n) => cancelRepair(r.id, n) }), r.id + ' cancelled.') }, 'Cancel'),
            h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => openRepairUpdate(d), r.id + ' updated.') }, 'Update progress'),
            h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => openCompleteRepair(d), (res) => (res.repaired ? r.id + ' completed.' : r.id + ' closed as unrepairable.')) }, icon('check', 16), 'Complete repair'),
        ] : r.status === 'Unrepairable' && d.asset.status === 'On Hold' ? [
            h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => openRetirementForm({ assetId: r.tag }), (id) => 'Retirement ' + id + ' proposed.') }, 'Propose retirement'),
        ] : []));

        const overview = detailGrid(
            panel('Repair', details([
                ['Reference', h('span', { class: 'mono', text: r.id })], ['Status', badge(r.status)], ['Type', x.type], ['Vendor / supplier', r.vendor], ['Technician', r.technician || null], ['Fault', x.fault],
                ['Opened', fmtDate(x.openedAt)], ['Expected back', x.expectedDate ? fmtDate(x.expectedDate) + (r.overdue ? ' · past due' : '') : null], ['Completed', x.completedAt ? fmtDate(x.completedAt) : null],
                ['Estimated cost', fmtPeso(x.estimate || 0)], ['Final cost', x.finalCost === null || x.finalCost === undefined ? null : h('strong', { text: fmtPeso(x.finalCost) })], ['Outcome', x.outcome || null], ['Notes', x.notes || null],
            ])),
            panel('Equipment', equipmentDetail(d.product, [
                ['Asset', link(maskedHref('/inventory/assets', r.tag), r.tag)], ['Product model', d.product.name], ['Serial number', h('span', { class: 'mono', text: r.serial || '—' })], ['Asset status', badge(d.asset.status)],
                ['Condition', d.asset.condition], ['Location', d.location], ['Warranty until', fmtDate(d.asset.warrantyEnd) + (d.warrantyActive ? ' · active' : ' · expired')],
                ['Incident', d.incident ? link(maskedHref('/maintenance/incidents', d.incident.id), d.incident.id) : null],
            ])));

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(r.status),
                h('span', { class: 'asset-head__meta', text: r.equipment + ' · ' + r.tag + ' · ' + r.type }),
            ],
            notices: [
                r.overdue ? h('div', { class: 'callout' }, icon('alert', 16), h('div', { text: 'This repair was expected back on ' + fmtDate(x.expectedDate) + '. Follow up with ' + (r.vendor === 'In-house' ? 'the technician' : r.vendor) + '.' })) : null,
                r.status === 'Unrepairable' ? h('div', { class: 'callout' }, icon('info', 16), h('div', { text: 'This asset could not be repaired and is on hold. Consider proposing its retirement.' })) : null,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                activity: timeline(toTimeline(x.events)),
            },
        });
    }
    await render();
}
