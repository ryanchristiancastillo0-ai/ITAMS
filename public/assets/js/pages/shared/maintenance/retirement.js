import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate, fmtPeso } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction, can } from '../../../core/page.js';
import { listRetirements, retirementFacets, retirementSummary, getRetirement, approveRetirement, rejectRetirement, cancelRetirement } from '../../../services/retirementService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { openRetirementForm, openCompleteRetirement } from '../components/maintenance-dialogs.js';
import { kpiRow, stack, link, equipmentCell } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

export async function mount(root, { ctx }) {
    const admin = can(ctx, 'retirement.approve');
    const [rows, facets, sum] = await Promise.all([listRetirements(), retirementFacets(), retirementSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Awaiting approval', value: s.proposed, sub: admin ? 'Needs your decision' : 'Waiting for an administrator', icon: 'clock', tone: s.proposed ? 'warning' : '' },
        { label: 'Approved, not disposed', value: s.approved, sub: 'Ready to be completed', icon: 'check' },
        { label: 'Data removal required', value: s.dataPending, sub: 'Open items with data-bearing devices', icon: 'alert' },
        { label: 'Retired assets', value: s.retired, sub: fmtPeso(s.writtenOff) + ' book value written off', icon: 'box' },
    ]));
    paintKpis(sum);
    async function refresh() { const [r, s] = await Promise.all([listRetirements(), retirementSummary()]); table.setRows(r); paintKpis(s); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };
    const ask = (title, intro, confirmLabel, run, done) => attempt(() => reasonDialog({ title, intro, confirmLabel, run }), done);

    const table = dataTable({
        entity: 'retirements', selection: { id: (r) => r.id, singular: 'retirement', describe: (r) => r.id + ' · ' + r.tag }, rows, csvName: `itams-retirement-${TODAY}.csv`, searchPlaceholder: 'Search reference, asset, reason, method…',
        searchText: (r) => [r.id, r.tag, r.equipment, r.serial, r.reason, r.method].join(' '), defaultSort: { key: 'proposed', dir: 'desc' }, pageSize: 10,
        filters: [
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'reason', label: 'Reason', options: facets.reasons, get: (r) => r.reason },
            { key: 'method', label: 'Method', options: facets.methods, get: (r) => r.method },
        ],
        columns: [
            { key: 'id', label: 'Reference', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/maintenance/retirement', r.id), r.id) },
            { key: 'equipment', label: 'Equipment', value: (r) => r.equipment, render: (r) => equipmentCell(r.equipment, r.tag) },
            { key: 'tag', label: 'Asset tag', value: (r) => r.tag, hidden: true },
            { key: 'reason', label: 'Reason', className: 'cell-wide', value: (r) => r.reason, render: (r) => stack(r.reason, r.method) },
            { key: 'method', label: 'Method', value: (r) => r.method, hidden: true },
            { key: 'age', label: 'Age', value: (r) => r.ageYears, className: 'nowrap num', render: (r) => r.ageYears + ' yr', csvValue: (r) => r.ageYears },
            { key: 'book', label: 'Book value', value: (r) => r.bookValue, className: 'nowrap num', render: (r) => fmtPeso(r.bookValue), csvValue: (r) => Number(r.bookValue).toFixed(2) },
            { key: 'data', label: 'Data removal', value: (r) => (!r.dataBearing ? 'Not applicable' : r.dataWiped ? 'Confirmed' : 'Required'), className: 'nowrap', render: (r) => (!r.dataBearing ? '—' : r.dataWiped ? badge('Confirmed', 'success') : badge('Required', 'warning')) },
            { key: 'proposed', label: 'Proposed', value: (r) => r.proposedAt + r.id, className: 'nowrap', render: (r) => stack(fmtDate(r.proposedAt), r.proposedBy), csvValue: (r) => r.proposedAt },
            { key: 'completed', label: 'Completed', value: (r) => r.completedAt, hidden: true },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => {
                    if (!r.open) { return rowActions([viewAction(maskedHref('/maintenance/retirement', r.id), 'View Retirement', 'Open the full record of this retirement.')], r.id); }
                    const items = [];
                    if (r.status === 'Proposed' && admin) {
                        items.push({ label: 'Approve', title: 'Approve Retirement', desc: 'Approve retiring this equipment.', onClick: () => attempt(() => approveRetirement(r.id).then(() => true), r.id + ' approved.') });
                        items.push({ label: 'Reject', danger: true, title: 'Reject Retirement', desc: 'Decline this proposal. The equipment stays in service.', onClick: () => ask('Reject ' + r.id + '?', 'The equipment stays in service.', 'Reject', (n) => rejectRetirement(r.id, n), r.id + ' rejected.') });
                    }
                    if (r.status === 'Approved') { items.push({ label: 'Complete', title: 'Complete Retirement', desc: 'Mark this equipment as retired. This cannot be undone.', onClick: async () => { const d = await getRetirement(r.id); attempt(() => openCompleteRetirement(d), r.tag + ' retired.'); } }); }
                    items.push({ label: 'Cancel', danger: true, title: 'Cancel Retirement', desc: 'Withdraw this proposal. The equipment stays in service.', onClick: () => ask('Cancel ' + r.id + '?', 'The equipment stays in service.', 'Cancel retirement', (n) => cancelRetirement(r.id, n), r.id + ' cancelled.') });
                    return rowActions(items, r.id);
                },
            },
        ],
    });
    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openRetirementForm(), (id) => 'Retirement ' + id + ' proposed.') }, icon('plus', 16), 'Propose retirement'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/maintenance/retirement/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
