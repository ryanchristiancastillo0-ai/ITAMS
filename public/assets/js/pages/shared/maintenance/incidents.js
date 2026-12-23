import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction } from '../../../core/page.js';
import { listIncidents, incidentFacets, incidentSummary, incidentFormData, resolveIncident } from '../../../services/incidentService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { openIncidentForm, openStartIncident, openRepairForm } from '../components/maintenance-dialogs.js';
import { kpiRow, stack, link, equipmentCell } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

const rank = { Critical: 0, High: 1, Medium: 2, Low: 3 };

export async function mount(root) {
    const [rows, facets, sum] = await Promise.all([listIncidents(), incidentFacets(), incidentSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Open', value: s.open, sub: 'Waiting for a technician', icon: 'alert', tone: s.open ? 'warning' : '' },
        { label: 'In progress', value: s.progress, sub: 'Being worked on', icon: 'clock' },
        { label: 'Critical or high', value: s.urgent, sub: s.urgent ? 'Needs attention first' : 'Nothing urgent', icon: 'alert', tone: s.urgent ? 'danger' : '' },
        { label: 'Resolved (30 days)', value: s.resolved30, sub: 'Closed out recently', icon: 'check' },
    ]));
    paintKpis(sum);
    async function refresh() { const [r, s] = await Promise.all([listIncidents(), incidentSummary()]); table.setRows(r); paintKpis(s); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    const table = dataTable({
        entity: 'incidents', selection: { id: (r) => r.id, singular: 'incident', describe: (r) => r.id + ' · ' + r.tag }, rows, csvName: `itams-incidents-${TODAY}.csv`, searchPlaceholder: 'Search reference, asset, problem, reporter…',
        searchText: (r) => [r.id, r.tag, r.equipment, r.serial, r.type, r.description, r.reporter, r.assignee].join(' '), defaultSort: { key: 'severity', dir: 'asc' }, pageSize: 10,
        initialQuery: new URLSearchParams(location.search).get('q') || '',
        filters: [
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'severity', label: 'Severity', options: facets.severities, get: (r) => r.severity },
            { key: 'type', label: 'Type', options: facets.types, get: (r) => r.type },
        ],
        columns: [
            { key: 'id', label: 'Reference', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/maintenance/incidents', r.id), r.id) },
            { key: 'equipment', label: 'Equipment', value: (r) => r.equipment, render: (r) => equipmentCell(r.equipment, r.tag) },
            { key: 'tag', label: 'Asset tag', value: (r) => r.tag, hidden: true },
            { key: 'problem', label: 'Problem', className: 'cell-wide', value: (r) => r.type + ' ' + r.description, render: (r) => stack(r.type, r.description) },
            { key: 'description', label: 'Description', value: (r) => r.description, hidden: true },
            { key: 'type', label: 'Type', value: (r) => r.type, hidden: true },
            { key: 'severity', label: 'Severity', value: (r) => rank[r.severity] + r.id, className: 'nowrap', render: (r) => badge(r.severity), csvValue: (r) => r.severity },
            { key: 'reported', label: 'Reported', value: (r) => r.reportedAt + r.id, className: 'nowrap', render: (r) => stack(fmtDate(r.reportedAt), r.reporter), csvValue: (r) => r.reportedAt },
            { key: 'assignee', label: 'Assigned to', value: (r) => r.assignee, className: 'nowrap', render: (r) => r.assignee || (r.open ? badge('Unassigned', 'warning') : '—') },
            { key: 'age', label: 'Age', value: (r) => r.ageDays, className: 'nowrap num', render: (r) => (r.open ? r.ageDays + ' d' : '—'), csvValue: (r) => r.ageDays },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => {
                    if (!r.open) { return rowActions([viewAction(maskedHref('/maintenance/incidents', r.id), 'View Incident', 'Open the full record of this incident.')], r.id); }
                    const items = [];
                    if (r.status === 'Open') { items.push({ label: 'Assign', title: 'Assign Technician', desc: 'Assign a technician to start work on this incident.', onClick: async () => { const fd = await incidentFormData(); attempt(() => openStartIncident(r, fd.technicians), r.id + ' assigned.'); } }); }
                    if (!r.repairId) {
                        items.push({ label: 'Repair', title: 'Open Repair', desc: 'Create a repair for this incident\'s equipment.', onClick: () => attempt(() => openRepairForm({ assetId: r.tag, incidentId: r.id, fault: r.description }), (id) => 'Repair ' + id + ' opened.') });
                        if (r.status === 'In Progress') { items.push({ label: 'Resolve', title: 'Resolve Incident', desc: 'Mark this incident resolved and record how it was fixed.', onClick: () => attempt(() => reasonDialog({ title: 'Resolve ' + r.id, label: 'How was it resolved?', confirmLabel: 'Resolve', run: (n) => resolveIncident(r.id, n) }), r.id + ' resolved.') }); }
                    }
                    return rowActions(items, r.id);
                },
            },
        ],
    });
    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openIncidentForm(), (id) => 'Incident ' + id + ' reported.') }, icon('plus', 16), 'Report incident'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/maintenance/incidents/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
