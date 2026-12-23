import { go } from '../../../core/portal.js';
import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction, can } from '../../../core/page.js';
import { listClearances, clearanceFacets, clearanceSummary, beginClearance, cancelClearance } from '../../../services/clearanceService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { openClearanceForm } from '../components/organization-dialogs.js';
import { kpiRow, stack, link } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { maskId, employeeHref, maskedHref } from '../../../core/idMask.js';

export async function mount(root, { ctx }) {
    const canStart = can(ctx, 'clearance.initiate');
    const [rows, facets, sum] = await Promise.all([listClearances(), clearanceFacets(), clearanceSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'In progress', value: s.progress, sub: s.pending + ' scheduled', icon: 'clock' },
        { label: 'Equipment outstanding', value: s.equipment, sub: 'Still held by people being cleared', icon: 'box', tone: s.equipment ? 'warning' : '' },
        { label: 'Past last working day', value: s.overdue, sub: s.overdue ? 'Not yet cleared' : 'None', icon: 'alert', tone: s.overdue ? 'danger' : '' },
        { label: 'Cleared', value: s.cleared, sub: 'Completed clearances', icon: 'check' },
    ]));
    paintKpis(sum);
    async function refresh() { const [r, s] = await Promise.all([listClearances(), clearanceSummary()]); table.setRows(r); paintKpis(s); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    const table = dataTable({
        entity: 'clearances', selection: { id: (r) => r.id, singular: 'clearance', describe: (r) => r.id + ' · ' + r.employee }, rows, csvName: `itams-it-clearance-${TODAY}.csv`, searchPlaceholder: 'Search reference, employee, department…',
        searchText: (r) => [r.id, r.employee, maskId(r.employeeId), r.department, r.reason].join(' '), defaultSort: { key: 'last', dir: 'desc' }, pageSize: 10,
        filters: [
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'reason', label: 'Reason', options: facets.reasons, get: (r) => r.reason },
            { key: 'department', label: 'Department', options: facets.departments, get: (r) => r.department },
        ],
        columns: [
            { key: 'id', label: 'Reference', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/organization/clearance', r.id), r.id) },
            { key: 'employee', label: 'Employee', value: (r) => r.employee, render: (r) => h('span', { class: 'cell-stack' }, h('a', { class: 'row-link', href: employeeHref(r.employeeId), text: r.employee }), h('span', { class: 'cell-stack__sub', text: r.position })) },
            { key: 'department', label: 'Department', value: (r) => r.department },
            { key: 'reason', label: 'Reason', value: (r) => r.reason, className: 'nowrap' },
            { key: 'last', label: 'Last working day', value: (r) => r.lastDay + r.id, className: 'nowrap', render: (r) => stack(fmtDate(r.lastDay), r.overdue ? 'Past due' : r.open && r.daysToLast >= 0 ? 'In ' + r.daysToLast + ' day' + (r.daysToLast === 1 ? '' : 's') : ''), csvValue: (r) => r.lastDay },
            { key: 'equipment', label: 'Equipment out', value: (r) => r.outstanding, className: 'nowrap num', render: (r) => (r.outstanding ? h('strong', { text: String(r.outstanding) }) : '0') },
            { key: 'progress', label: 'Checklist', value: (r) => r.done / r.total, className: 'nowrap', render: (r) => r.done + ' of ' + r.total, csvValue: (r) => r.done + '/' + r.total },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => (r.ready ? badge('Ready for approval') : badge(r.status, r.status === 'Cleared' ? 'success' : r.status === 'Pending' ? 'warning' : undefined)) },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => {
                    if (!r.open) { return rowActions([viewAction(maskedHref('/organization/clearance', r.id), 'View Clearance', 'Open the full record of this clearance.')], r.id); }
                    const items = [];
                    if (r.status === 'Pending') { items.push({ label: 'Begin', title: 'Begin Clearance', desc: 'Start this clearance so its checklist can be worked through.', onClick: () => attempt(() => beginClearance(r.id).then(() => true), r.id + ' started.') }); }
                    else { items.push({ label: 'Open checklist', title: 'Open Checklist', desc: 'Go to this clearance and its checklist.', onClick: () => { go(maskedHref('/organization/clearance', r.id)); } }); }
                    if (canStart) { items.push({ label: 'Cancel', danger: true, title: 'Cancel Clearance', desc: 'Stop this clearance. The employee stays on the active staff list.', onClick: () => attempt(() => reasonDialog({ title: 'Cancel ' + r.id + '?', intro: r.employee + ' stays on the active staff list.', confirmLabel: 'Cancel clearance', run: (n) => cancelClearance(r.id, n) }), r.id + ' cancelled.') }); }
                    return rowActions(items, r.id);
                },
            },
        ],
    });
    if (canStart) setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openClearanceForm(), (id) => 'Clearance ' + id + ' scheduled.') }, icon('plus', 16), 'Start clearance'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/organization/clearance/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
