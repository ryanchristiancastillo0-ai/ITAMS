import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dataTable } from '../../core/dataTable.js';
import { confirmDialog } from '../../core/modal.js';
import { toast } from '../../core/toast.js';
import { badge, fmtDate } from '../../core/ui.js';
import { setHeaderActions, rowActions } from '../../core/page.js';
import { myReturns } from '../../services/selfService.js';
import { cancelReturn } from '../../services/returnService.js';
import { stack } from '../shared/components/ui-parts.js';
import { openReturnRequest } from './components/employee-dialogs.js';
import { TODAY } from '../../mock/seed.js';

export async function mount(root) {
    const table = dataTable({
        entity: 'return requests', rows: await myReturns(), csvName: `my-returns-${TODAY}.csv`, searchPlaceholder: 'Search return requests…', searchText: (r) => [r.id, r.equipment, r.tag, r.reason].join(' '), defaultSort: { key: 'req', dir: 'desc' }, pageSize: 10,
        filters: [{ key: 'status', label: 'Status', options: ['Pending', 'Completed', 'Rejected', 'Cancelled'], get: (r) => r.status }],
        columns: [
            { key: 'id', label: 'Request', value: (r) => r.id, className: 'nowrap', render: (r) => h('span', { class: 'mono', text: r.id }) },
            { key: 'item', label: 'Equipment', value: (r) => r.equipment, render: (r) => stack(r.equipment, r.tag) },
            { key: 'reason', label: 'Reason', value: (r) => r.reason },
            { key: 'pref', label: 'Preferred date', value: (r) => r.preferredDate, className: 'nowrap', render: (r) => (r.preferredDate ? fmtDate(r.preferredDate) : '—'), csvValue: (r) => r.preferredDate },
            { key: 'req', label: 'Requested', value: (r) => r.requestedAt + r.id, className: 'nowrap', render: (r) => fmtDate(r.requestedAt), csvValue: (r) => r.requestedAt },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            { key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap', render: (r) => (r.status === 'Pending' ? rowActions([{ label: 'Cancel request', danger: true, title: 'Cancel Return Request', desc: 'Withdraw this return request. You keep the equipment.', onClick: async () => {
                if (!(await confirmDialog({ title: 'Cancel ' + r.id + '?', message: 'You keep the equipment.', confirmLabel: 'Cancel request', tone: 'danger' }))) { return; }
                try { await cancelReturn(r.id, 'Cancelled by employee'); table.setRows(await myReturns()); toast(r.id + ' cancelled.'); } catch (e) { toast(e.message, 'danger'); }
            } }], r.id) : '') },
        ],
    });
    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
        try { const out = await openReturnRequest(); if (out !== null) { table.setRows(await myReturns()); toast('Return request submitted.'); } } catch (e) { toast(e.message, 'danger'); }
    } }, icon('plus', 16), 'Request a return'));
    // The kpi strip and table frame are rendered by app/Views/pages/employee/return-requests/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
