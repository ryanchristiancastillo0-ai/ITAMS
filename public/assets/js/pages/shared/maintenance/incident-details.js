import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate } from '../../../core/ui.js';
import { setHeaderActions } from '../../../core/page.js';
import { getIncident, resolveIncident, closeIncident, declareLost } from '../../../services/incidentService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { openStartIncident, openRepairForm } from '../components/maintenance-dialogs.js';
import { panel, headingFor, toTimeline, link, detailGrid, fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { personInlineForEmployee } from '../../../core/avatar.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

export async function mount(root, { args }) {
    async function render() {
        const d = await getIncident(args.id);
        headingFor({ parentHref: '/maintenance/incidents', parentLabel: 'Incidents', title: d ? d.row.id : 'Incident not found', doc: d ? d.row.id : 'Incident not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No incident ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/maintenance/incidents', text: 'Back to Incidents' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, i = d.incident;
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(typeof msg === 'function' ? msg(out) : msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };
        const ask = (title, intro, label, confirmLabel, run, done) => again(() => reasonDialog({ title, intro, label, confirmLabel, run }), done);

        const acts = [];
        if (r.open) {
            if (r.status === 'Open') { acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => openStartIncident(r, d.technicians), r.id + ' assigned.') }, 'Assign technician')); }
            acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => ask('Close ' + r.id + '?', 'Closes the report without further action (duplicate, no fault found, or reported in error).', 'Reason', 'Close incident', (n) => closeIncident(r.id, n), r.id + ' closed.') }, 'Close'));
            if ((i.type === 'Loss' || i.type === 'Theft') && d.asset.status !== 'Lost') {
                acts.push(h('button', { type: 'button', class: 'btn btn-light', disabled: Boolean(d.lock), title: d.lock || null, onclick: () => ask('Declare ' + r.tag + ' lost?', 'The asset is marked Lost and its current assignment ends.', 'Search or police report details', 'Declare lost', (n) => declareLost(r.id, n), r.tag + ' declared lost.') }, 'Declare lost'));
            }
            if (!r.repairId && i.type !== 'Loss' && i.type !== 'Theft') {
                acts.push(h('button', { type: 'button', class: 'btn btn-light', disabled: Boolean(d.lock) || !['Available', 'On Hold', 'Assigned'].includes(d.asset.status), title: d.lock || null, onclick: () => again(() => openRepairForm({ assetId: r.tag, incidentId: r.id, fault: r.description }), (id) => 'Repair ' + id + ' opened.') }, icon('plus', 16), 'Create repair'));
                if (r.status === 'In Progress') { acts.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => ask('Resolve ' + r.id, '', 'How was it resolved?', 'Resolve', (n) => resolveIncident(r.id, n), r.id + ' resolved.') }, icon('check', 16), 'Resolve')); }
            }
        }
        setHeaderActions(...acts);

        const overview = detailGrid(
            panel('Incident', details([
                ['Reference', h('span', { class: 'mono', text: r.id })], ['Type', r.type], ['Severity', badge(r.severity)], ['Status', badge(r.status)], ['Reported by', personInlineForEmployee(r.reporter, i.reportedBy)], ['Reported on', fmtDate(r.reportedAt)],
                ['Assigned to', i.assignedTo ? personInlineForEmployee(r.assignee, i.assignedTo) : null], ['Open for', r.open ? r.ageDays + ' day' + (r.ageDays === 1 ? '' : 's') : null], ['Description', i.description], ['Resolution', i.resolution || null], ['Resolved on', i.resolvedAt ? fmtDate(i.resolvedAt) : null],
            ])),
            panel('Equipment', equipmentDetail(d.product, [
                ['Asset', link(maskedHref('/inventory/assets', r.tag), r.tag)], ['Product model', d.product.name], ['Serial number', h('span', { class: 'mono', text: r.serial || '—' })], ['Asset status', badge(d.asset.status)],
                ['Current holder', d.holder || null], ['Location', d.location], ['Warranty until', fmtDate(d.asset.warrantyEnd)],
            ])),
            panel('Repair', d.repair ? details([['Repair', link(maskedHref('/maintenance/repairs', d.repair.id), d.repair.id)], ['Type', d.repair.type], ['Status', badge(d.repair.status)], ['Opened', fmtDate(d.repair.openedAt)]])
                : h('p', { class: 'text-muted mb-0', text: 'No repair has been opened for this incident.' })));

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(r.status),
                badge(r.severity),
                h('span', { class: 'asset-head__meta', text: r.equipment + ' · ' + r.tag + ' · ' + r.type }),
            ],
            notices: [
                r.urgent ? h('div', { class: 'callout' }, icon('alert', 16), h('div', { text: r.severity + '-severity incident, open for ' + r.ageDays + ' day' + (r.ageDays === 1 ? '' : 's') + '.' })) : null,
                d.lock && r.open ? h('div', { class: 'callout' }, icon('info', 16), h('div', { text: d.lock })) : null,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                activity: timeline(toTimeline(i.events)),
            },
        });
    }
    await render();
}
