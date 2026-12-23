import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dataTable } from '../../core/dataTable.js';
import { confirmDialog } from '../../core/modal.js';
import { toast } from '../../core/toast.js';
import { badge, fmtDate } from '../../core/ui.js';
import { setHeaderActions, rowActions, viewAction } from '../../core/page.js';
import { listMyRequests, cancelRequest } from '../../services/requestService.js';
import { stack, link } from '../shared/components/ui-parts.js';
import { TODAY } from '../../mock/seed.js';
import { maskedHref } from '../../core/idMask.js';

export async function mount(root) {
    const rows = await listMyRequests();
    const table = dataTable({
        entity: 'requests', rows, csvName: `my-requests-${TODAY}.csv`, searchPlaceholder: 'Search my requests…', searchText: (r) => [r.id, r.product, r.status].join(' '), defaultSort: { key: 'created', dir: 'desc' }, pageSize: 10,
        filters: [{ key: 'status', label: 'Status', options: ['Pending', 'Approved', 'Waiting for Stock', 'Fulfilled', 'Rejected', 'Cancelled'], get: (r) => r.status }],
        columns: [
            { key: 'id', label: 'Request', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/employee/my-requests', r.id), r.id) },
            { key: 'item', label: 'Item', value: (r) => r.product, render: (r) => stack(r.product, r.kind + ' · ' + r.category) },
            { key: 'qty', label: 'Qty', value: (r) => r.qty, className: 'nowrap num' },
            { key: 'needed', label: 'Needed by', value: (r) => r.neededBy, className: 'nowrap', render: (r) => fmtDate(r.neededBy), csvValue: (r) => r.neededBy },
            { key: 'created', label: 'Submitted', value: (r) => r.createdAt + r.id, className: 'nowrap', render: (r) => fmtDate(r.createdAt), csvValue: (r) => r.createdAt },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            { key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap', render: (r) => rowActions([
                viewAction(maskedHref('/employee/my-requests', r.id), 'View Request', 'Open the full details of this request.'),
                ...(r.status === 'Pending' ? [{ label: 'Cancel request', danger: true, title: 'Cancel Request', desc: 'Withdraw this pending request.', onClick: async () => {
                    if (!(await confirmDialog({ title: 'Cancel ' + r.id + '?', message: 'The request will be withdrawn.', confirmLabel: 'Cancel request', tone: 'danger' }))) { return; }
                    try { await cancelRequest(r.id); table.setRows(await listMyRequests()); toast(r.id + ' cancelled.'); } catch (e) { toast(e.message, 'danger'); }
                } }] : []),
            ], r.id) },
        ],
    });
    setHeaderActions(h('a', { class: 'btn btn-primary', href: '/employee/my-requests/create' }, icon('plus', 16), 'New request'));
    // The kpi strip and table frame are rendered by app/Views/pages/employee/my-requests/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
