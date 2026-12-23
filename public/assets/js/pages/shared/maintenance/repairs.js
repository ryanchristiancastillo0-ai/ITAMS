import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate, fmtPeso } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction } from '../../../core/page.js';
import { listRepairs, repairFacets, repairSummary, getRepair } from '../../../services/repairService.js';
import { openRepairForm, openRepairUpdate, openCompleteRepair } from '../components/maintenance-dialogs.js';
import { kpiRow, stack, link, equipmentCell } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

export async function mount(root) {
    const [rows, facets, sum] = await Promise.all([listRepairs(), repairFacets(), repairSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Open repairs', value: s.open, sub: fmtPeso(s.estimate) + ' estimated', icon: 'box' },
        { label: 'Awaiting parts', value: s.parts, sub: s.parts ? 'Blocked on a part' : 'Nothing blocked', icon: 'clock', tone: s.parts ? 'warning' : '' },
        { label: 'Past expected date', value: s.overdue, sub: s.overdue ? 'Chase the vendor or technician' : 'On schedule', icon: 'alert', tone: s.overdue ? 'danger' : '' },
        { label: 'Repair spend (90 days)', value: fmtPeso(s.spent90), sub: 'Final cost of completed repairs', icon: 'check' },
    ]));
    paintKpis(sum);
    async function refresh() { const [r, s] = await Promise.all([listRepairs(), repairSummary()]); table.setRows(r); paintKpis(s); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    const table = dataTable({
        entity: 'repairs', selection: { id: (r) => r.id, singular: 'repair', describe: (r) => r.id + ' · ' + r.tag }, rows, csvName: `itams-repairs-${TODAY}.csv`, searchPlaceholder: 'Search reference, asset, fault, vendor…',
        searchText: (r) => [r.id, r.tag, r.equipment, r.serial, r.fault, r.vendor, r.technician].join(' '), defaultSort: { key: 'opened', dir: 'desc' }, pageSize: 10,
        initialQuery: new URLSearchParams(location.search).get('q') || '',
        filters: [
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'type', label: 'Type', options: facets.types, get: (r) => r.type },
            { key: 'vendor', label: 'Vendor', options: facets.vendors, get: (r) => r.vendor },
        ],
        columns: [
            { key: 'id', label: 'Reference', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/maintenance/repairs', r.id), r.id) },
            { key: 'equipment', label: 'Equipment', value: (r) => r.equipment, render: (r) => equipmentCell(r.equipment, r.tag) },
            { key: 'tag', label: 'Asset tag', value: (r) => r.tag, hidden: true },
            { key: 'fault', label: 'Fault', className: 'cell-wide', value: (r) => r.fault, render: (r) => stack(r.fault, r.type + ' · ' + r.vendor) },
            { key: 'type', label: 'Type', value: (r) => r.type, hidden: true },
            { key: 'vendor', label: 'Vendor', value: (r) => r.vendor, hidden: true },
            { key: 'opened', label: 'Opened', value: (r) => r.openedAt + r.id, className: 'nowrap', render: (r) => stack(fmtDate(r.openedAt), r.open ? r.ageDays + ' day' + (r.ageDays === 1 ? '' : 's') + ' ago' : ''), csvValue: (r) => r.openedAt },
            { key: 'expected', label: 'Expected back', value: (r) => r.expectedDate, className: 'nowrap', render: (r) => (r.expectedDate ? stack(fmtDate(r.expectedDate), r.overdue ? 'Past due' : '') : '—'), csvValue: (r) => r.expectedDate },
            { key: 'completed', label: 'Completed', value: (r) => r.completedAt, hidden: true },
            { key: 'cost', label: 'Cost', value: (r) => r.cost, className: 'nowrap num', render: (r) => stack(fmtPeso(r.cost), r.finalCost === null || r.finalCost === undefined ? 'Estimate' : 'Final'), csvValue: (r) => Number(r.cost).toFixed(2) },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => (r.open ? rowActions([
                    { label: 'Update', title: 'Update Repair', desc: 'Record progress or new details for this repair.', onClick: async () => { const d = await getRepair(r.id); attempt(() => openRepairUpdate(d), r.id + ' updated.'); } },
                    { label: 'Complete', title: 'Complete Repair', desc: 'Close this repair as fixed, or as unrepairable.', onClick: async () => { const d = await getRepair(r.id); attempt(() => openCompleteRepair(d), (res) => r.id + (res.repaired ? ' completed. ' + r.tag + ' is available again.' : ' closed as unrepairable.')); } },
                ], r.id) : rowActions([viewAction(maskedHref('/maintenance/repairs', r.id), 'View Repair', 'Open the full record of this repair.')], r.id)),
            },
        ],
    });
    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openRepairForm(), (id) => 'Repair ' + id + ' opened.') }, icon('plus', 16), 'New repair'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/maintenance/repairs/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
