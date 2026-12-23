import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction } from '../../../core/page.js';
import { listAssignments, assignmentFacets, assignmentSummary, acknowledgeAssignment } from '../../../services/assignmentService.js';
import { openAssignForm, openReturnForm, openTransferForm, openExtendLoan } from '../components/transaction-dialogs.js';
import { kpiRow, stack, link, equipmentCell } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

export async function mount(root) {
    const [rows, facets, sum] = await Promise.all([listAssignments(), assignmentFacets(), assignmentSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Active assignments', value: s.active, sub: s.inactiveHolders ? s.inactiveHolders + ' held by inactive employees' : 'Equipment currently in use', icon: 'box' },
        { label: 'Temporary loans', value: s.loans, sub: s.overdue ? s.overdue + ' overdue' : 'None overdue', icon: 'clock', tone: s.overdue ? 'danger' : '' },
        { label: 'Awaiting acknowledgement', value: s.unacknowledged, sub: 'Holder has not confirmed receipt', icon: 'alert', tone: s.unacknowledged ? 'warning' : '' },
        { label: 'Returned (30 days)', value: s.returned30, sub: 'Assignments closed recently', icon: 'returns' },
    ]));
    paintKpis(sum);

    async function refresh() { const [r, s] = await Promise.all([listAssignments(), assignmentSummary()]); table.setRows(r); paintKpis(s); }
    const run = async (promise, message) => { try { const r = await promise; if (r !== null && r !== undefined) { await refresh(); toast(message(r)); } } catch (e) { toast(e.message, 'danger'); } };

    const table = dataTable({
        entity: 'assignments', selection: { id: (r) => r.id, singular: 'assignment', describe: (r) => r.id + ' · ' + r.tag }, rows, csvName: `itams-assignments-${TODAY}.csv`, searchPlaceholder: 'Search reference, asset, holder, serial…',
        searchText: (r) => [r.id, r.tag, r.equipment, r.serial, r.holder, r.department, r.contact].join(' '), defaultSort: { key: 'start', dir: 'desc' }, pageSize: 10,
        initialQuery: new URLSearchParams(location.search).get('q') || '',
        filters: [
            { key: 'state', label: 'Status', options: facets.states, get: (r) => r.state },
            { key: 'kind', label: 'Type', options: facets.kinds, get: (r) => r.kind },
            { key: 'department', label: 'Department', options: facets.departments, get: (r) => r.department },
            { key: 'ack', label: 'Receipt', options: ['Acknowledged', 'Pending'], get: (r) => (r.open ? (r.acknowledged ? 'Acknowledged' : 'Pending') : 'Acknowledged') },
        ],
        columns: [
            { key: 'id', label: 'Reference', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/assignments', r.id), r.id) },
            { key: 'equipment', label: 'Equipment', value: (r) => r.equipment, render: (r) => equipmentCell(r.equipment, r.tag) },
            { key: 'tag', label: 'Asset tag', value: (r) => r.tag, hidden: true },
            { key: 'serial', label: 'Serial number', value: (r) => r.serial, hidden: true },
            { key: 'holder', label: 'Holder', value: (r) => r.holder, render: (r) => stack(r.holder, r.holderSub) },
            { key: 'department', label: 'Department', value: (r) => r.department },
            { key: 'contact', label: 'Contact person', value: (r) => r.contact, hidden: true },
            { key: 'kind', label: 'Type', value: (r) => r.kind, className: 'nowrap', render: (r) => stack(r.kind, r.expectedReturn ? 'Due ' + fmtDate(r.expectedReturn) : '') , csvValue: (r) => r.kind },
            { key: 'expectedReturn', label: 'Expected return', value: (r) => r.expectedReturn, hidden: true },
            { key: 'start', label: 'Start date', value: (r) => r.startDate + r.id, className: 'nowrap', render: (r) => fmtDate(r.startDate), csvValue: (r) => r.startDate },
            { key: 'end', label: 'End date', value: (r) => r.endDate, hidden: true },
            { key: 'ack', label: 'Receipt', value: (r) => (r.acknowledged ? 'Acknowledged' : 'Pending'), className: 'nowrap', render: (r) => (r.open && !r.acknowledged ? badge('Pending', 'warning') : r.open ? 'Acknowledged' : '—') },
            { key: 'state', label: 'Status', value: (r) => r.state, className: 'nowrap', render: (r) => stackBadge(r) },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => {
                    if (!r.open) { return rowActions([viewAction(maskedHref('/assignments', r.id), 'View Assignment', 'Open the full record of this assignment.')], r.id); }
                    const items = [{ label: 'Return', title: 'Request Return', desc: 'Start a return so this equipment goes back to inventory.', onClick: () => run(openReturnForm({ assignmentId: r.id }), (id) => 'Return ' + id + ' requested.') }];
                    if (!r.locked) { items.push({ label: 'Transfer', title: 'Transfer Asset', desc: 'Request a transfer of this equipment to another holder.', onClick: () => run(openTransferForm({ type: 'Holder', assetId: r.tag }), (id) => 'Transfer ' + id + ' requested.') }); }
                    if (!r.acknowledged) { items.push({ label: 'Acknowledge', title: 'Acknowledge Receipt', desc: 'Confirm that the holder has received this equipment.', onClick: () => run(acknowledgeAssignment(r.id).then(() => true), () => 'Receipt acknowledged for ' + r.id + '.') }); }
                    else if (r.kind === 'Loan') { items.push({ label: 'Extend', title: 'Extend Loan', desc: 'Give this loan a later return date.', onClick: () => run(openExtendLoan(r), () => 'Loan extended.') }); }
                    return rowActions(items, r.id);
                },
            },
        ],
    });
    function stackBadge(r) { return r.state === 'Overdue' ? h('span', { class: 'cell-stack' }, badge('Overdue'), h('span', { class: 'cell-stack__sub', text: r.overdueDays + ' day' + (r.overdueDays === 1 ? '' : 's') + ' late' })) : badge(r.state); }

    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => run(openAssignForm(), (id) => 'Assignment ' + id + ' created.') }, icon('plus', 16), 'New assignment'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/transactions/assignments/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
