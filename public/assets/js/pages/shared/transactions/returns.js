import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction } from '../../../core/page.js';
import { listReturns, returnFacets, returnSummary, getReturn, cancelReturn } from '../../../services/returnService.js';
import { openReturnForm, openCompleteReturn, reasonDialog } from '../components/transaction-dialogs.js';
import { kpiRow, stack, link, equipmentCell } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

export async function mount(root) {
    const [rows, facets, sum] = await Promise.all([listReturns(), returnFacets(), returnSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Pending returns', value: s.pending, sub: 'Waiting to be received', icon: 'returns' },
        { label: 'Requested by employees', value: s.portal, sub: 'Submitted from the employee portal', icon: 'info' },
        { label: 'Waiting 7+ days', value: s.stale, sub: s.stale ? 'Follow up with the holder' : 'Nothing is overdue', icon: 'clock', tone: s.stale ? 'warning' : '' },
        { label: 'Completed (30 days)', value: s.completed30, sub: 'Items received back', icon: 'check' },
    ]));
    paintKpis(sum);

    async function refresh() { const [r, s] = await Promise.all([listReturns(), returnSummary()]); table.setRows(r); paintKpis(s); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    const table = dataTable({
        entity: 'returns', selection: { id: (r) => r.id, singular: 'return', describe: (r) => r.id + ' · ' + r.tag }, rows, csvName: `itams-returns-${TODAY}.csv`, searchPlaceholder: 'Search reference, asset, holder, reason…',
        searchText: (r) => [r.id, r.assignmentId, r.tag, r.equipment, r.serial, r.holder, r.reason].join(' '), defaultSort: { key: 'requested', dir: 'desc' }, pageSize: 10,
        filters: [
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'reason', label: 'Reason', options: facets.reasons, get: (r) => r.reason },
            { key: 'source', label: 'Source', options: ['Employee portal', 'IT staff'], get: (r) => r.source },
            { key: 'outcome', label: 'Outcome', options: facets.outcomes, get: (r) => r.outcome },
        ],
        columns: [
            { key: 'id', label: 'Reference', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/returns', r.id), r.id) },
            { key: 'equipment', label: 'Equipment', value: (r) => r.equipment, render: (r) => equipmentCell(r.equipment, r.tag) },
            { key: 'tag', label: 'Asset tag', value: (r) => r.tag, hidden: true },
            { key: 'assignment', label: 'Assignment', value: (r) => r.assignmentId, hidden: true },
            { key: 'holder', label: 'Returned by', value: (r) => r.holder, render: (r) => stack(r.holder, r.holderType === 'department' ? 'Shared department' : '') },
            { key: 'reason', label: 'Reason', className: 'cell-wide', value: (r) => r.reason },
            { key: 'source', label: 'Source', value: (r) => r.source, className: 'nowrap' },
            { key: 'requested', label: 'Requested', value: (r) => r.requestedAt + r.id, className: 'nowrap', render: (r) => stack(fmtDate(r.requestedAt), r.open && r.waitingDays ? r.waitingDays + ' day' + (r.waitingDays === 1 ? '' : 's') + ' ago' : ''), csvValue: (r) => r.requestedAt },
            { key: 'received', label: 'Received', value: (r) => r.receivedAt, className: 'nowrap', render: (r) => (r.receivedAt ? fmtDate(r.receivedAt) : '—'), csvValue: (r) => r.receivedAt },
            { key: 'outcome', label: 'Outcome', value: (r) => r.outcome, render: (r) => (r.outcome ? stack(r.outcome, r.condition ? 'Condition: ' + r.condition : '') : '—') },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => {
                    if (!r.open) { return rowActions([viewAction(maskedHref('/returns', r.id), 'View Return', 'Open the full record of this return.')], r.id); }
                    return rowActions([
                        { label: 'Receive', title: 'Receive Return', desc: 'Record that the equipment is back and update its status.', onClick: async () => { const d = await getReturn(r.id); attempt(() => openCompleteReturn(d), () => r.id + ' completed. ' + r.tag + ' updated.'); } },
                        { label: 'Cancel', danger: true, title: 'Cancel Return', desc: 'Stop this return. The equipment stays with its holder.', onClick: () => attempt(() => reasonDialog({ title: 'Cancel ' + r.id + '?', intro: 'The equipment stays with ' + r.holder + '.', confirmLabel: 'Cancel return', run: (note) => cancelReturn(r.id, note) }), r.id + ' cancelled.') },
                    ], r.id);
                },
            },
        ],
    });

    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openReturnForm(), (id) => 'Return ' + id + ' requested.') }, icon('plus', 16), 'Request return'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/transactions/returns/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
