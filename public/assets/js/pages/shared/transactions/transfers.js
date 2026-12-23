import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction, can } from '../../../core/page.js';
import { listTransfers, transferFacets, transferSummary, approveTransfer, rejectTransfer, cancelTransfer, completeTransfer } from '../../../services/transferService.js';
import { openTransferForm, reasonDialog } from '../components/transaction-dialogs.js';
import { kpiRow, stack, link, equipmentCell } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

export async function mount(root, { ctx }) {
    const admin = can(ctx, 'assignments.transfer');
    const [rows, facets, sum] = await Promise.all([listTransfers(), transferFacets(), transferSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Awaiting approval', value: s.pending, sub: admin ? 'Needs your decision' : 'Waiting for an administrator', icon: 'clock' },
        { label: 'Approved, in progress', value: s.transit, sub: 'Not yet received or handed over', icon: 'transfers' },
        { label: 'Past expected date', value: s.late, sub: s.late ? 'Follow up on these' : 'Nothing is late', icon: 'alert', tone: s.late ? 'danger' : '' },
        { label: 'Completed (30 days)', value: s.completed30, sub: 'Equipment moved or handed over', icon: 'check' },
    ]));
    paintKpis(sum);

    async function refresh() { const [r, s] = await Promise.all([listTransfers(), transferSummary()]); table.setRows(r); paintKpis(s); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };
    const ask = (r, title, intro, confirmLabel, run, done) => attempt(() => reasonDialog({ title, intro, confirmLabel, run }), done);

    const table = dataTable({
        entity: 'transfers', selection: { id: (r) => r.id, singular: 'transfer', describe: (r) => r.id + ' · ' + r.tag }, rows, csvName: `itams-transfers-${TODAY}.csv`, searchPlaceholder: 'Search reference, asset, from, to, reason…',
        searchText: (r) => [r.id, r.tag, r.equipment, r.serial, r.from, r.to, r.reason].join(' '), defaultSort: { key: 'requested', dir: 'desc' }, pageSize: 10,
        filters: [
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'type', label: 'Type', options: facets.types, get: (r) => r.type },
        ],
        columns: [
            { key: 'id', label: 'Reference', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/transfers', r.id), r.id) },
            { key: 'equipment', label: 'Equipment', value: (r) => r.equipment, render: (r) => equipmentCell(r.equipment, r.tag) },
            { key: 'tag', label: 'Asset tag', value: (r) => r.tag, hidden: true },
            { key: 'type', label: 'Type', value: (r) => r.type, className: 'nowrap', render: (r) => (r.type === 'Location' ? 'Location' : 'Holder') },
            { key: 'route', label: 'From → To', className: 'cell-wide', value: (r) => r.from + ' → ' + r.to, render: (r) => h('span', { class: 'cell-stack' }, h('span', { class: 'strong', text: r.from }), h('span', { class: 'cell-stack__sub', text: '→ ' + r.to })) },
            { key: 'from', label: 'From', value: (r) => r.from, hidden: true },
            { key: 'to', label: 'To', value: (r) => r.to, hidden: true },
            { key: 'reason', label: 'Reason', value: (r) => r.reason, hidden: true },
            { key: 'requested', label: 'Requested', value: (r) => r.requestedAt + r.id, className: 'nowrap', render: (r) => stack(fmtDate(r.requestedAt), r.requestedBy), csvValue: (r) => r.requestedAt },
            { key: 'expected', label: 'Expected', value: (r) => r.expectedDate, className: 'nowrap', render: (r) => (r.expectedDate ? stack(fmtDate(r.expectedDate), r.late ? 'Past due' : '') : '—'), csvValue: (r) => r.expectedDate },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status, r.status === 'Pending' ? 'warning' : r.status === 'Approved' ? 'success' : undefined) },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => {
                    if (!r.open) { return rowActions([viewAction(maskedHref('/transfers', r.id), 'View Transfer', 'Open the full record of this transfer.')], r.id); }
                    const items = [];
                    if (r.rawStatus === 'Pending' && admin) {
                        items.push({ label: 'Approve', title: 'Approve Transfer', desc: 'Approve this transfer so it can be carried out.', onClick: () => attempt(() => approveTransfer(r.id).then(() => true), r.id + ' approved.') });
                        items.push({ label: 'Reject', danger: true, title: 'Reject Transfer', desc: 'Decline this transfer. The requester is told why.', onClick: () => ask(r, 'Reject ' + r.id + '?', 'The requester is told why it was declined.', 'Reject transfer', (n) => rejectTransfer(r.id, n), r.id + ' rejected.') });
                    }
                    if (r.rawStatus === 'Approved') {
                        const label = r.type === 'Location' ? 'Confirm receipt' : 'Complete handover';
                        items.push({ label, title: label, desc: r.type === 'Location' ? 'Record the equipment at its new location.' : 'End the current assignment and make the new holder responsible.', onClick: async () => {
                            if (!(await confirmDialog({ title: label + ' for ' + r.id + '?', message: r.type === 'Location' ? r.tag + ' will be recorded at ' + r.to + '.' : 'The assignment for ' + r.from + ' ends and ' + r.to + ' becomes the holder of ' + r.tag + '.', confirmLabel: label }))) { return; }
                            attempt(() => completeTransfer(r.id).then(() => true), r.id + ' completed.');
                        } });
                    }
                    items.push({ label: 'Cancel', danger: true, title: 'Cancel Transfer', desc: 'Stop this transfer. The equipment stays where it is.', onClick: () => ask(r, 'Cancel ' + r.id + '?', 'The equipment stays where it is.', 'Cancel transfer', (n) => cancelTransfer(r.id, n), r.id + ' cancelled.') });
                    return rowActions(items, r.id);
                },
            },
        ],
    });

    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openTransferForm(), (id) => 'Transfer ' + id + ' requested.') }, icon('plus', 16), 'New transfer'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/transactions/transfers/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
