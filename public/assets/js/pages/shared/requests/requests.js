import { h } from '../../../core/dom.js';
import { dataTable } from '../../../core/dataTable.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate } from '../../../core/ui.js';
import { rowActions, viewAction } from '../../../core/page.js';
import { listRequests, requestFacets, requestSummary, approveRequest, rejectRequest } from '../../../services/requestService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { fulfilRequest } from '../components/request-actions.js';
import { kpiRow, stack, link } from '../components/ui-parts.js';
import { productCell } from '../../../core/productImage.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

export async function mount(root, { ctx }) {
    const me = ctx.user.id;
    const [rows, facets, sum] = await Promise.all([listRequests(), requestFacets(), requestSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Waiting for a decision', value: s.pending, sub: s.pending ? 'Review and approve or reject' : 'All caught up', icon: 'clock', tone: s.pending ? 'warning' : '' },
        { label: 'Approved', value: s.approved, sub: 'Ready to fulfil', icon: 'check' },
        { label: 'Waiting for stock', value: s.waiting, sub: 'No unit available yet', icon: 'box' },
        { label: 'Fulfilled (30 days)', value: s.fulfilled30, sub: s.total + ' requests in total', icon: 'transfers' },
    ]));
    paintKpis(sum);
    const refresh = async () => { const [r, s] = await Promise.all([listRequests(), requestSummary()]); table.setRows(r); paintKpis(s); };
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    const table = dataTable({
        entity: 'requests', selection: { id: (r) => r.id, singular: 'request', describe: (r) => r.id + ' · ' + r.requester }, rows, csvName: `itams-requests-${TODAY}.csv`, searchPlaceholder: 'Search request, employee or item…',
        searchText: (r) => [r.id, r.requester, r.product, r.department, r.category].join(' '), defaultSort: { key: 'created', dir: 'desc' }, pageSize: 10,
        filters: [{ key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status }, { key: 'kind', label: 'Type', options: facets.kinds, get: (r) => r.kind }, { key: 'dept', label: 'Department', options: facets.departments, get: (r) => r.department }],
        columns: [
            { key: 'id', label: 'Request', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/requests', r.id), r.id) },
            { key: 'requester', label: 'Requested by', value: (r) => r.requester, render: (r) => stack(r.requester, r.department) },
            { key: 'item', label: 'Item', value: (r) => r.product, className: 'cell-wide', render: (r) => productCell(r.product, r.kind + ' · ' + r.category, { productId: r.productId }) },
            { key: 'qty', label: 'Qty', value: (r) => r.qty, className: 'nowrap num' },
            { key: 'stock', label: 'In stock', value: (r) => r.available, className: 'nowrap num', render: (r) => (r.open ? (r.available >= r.qty ? String(r.available) : h('span', { class: 'text-danger', text: r.available + ' (short)' })) : '—'), csv: false },
            { key: 'needed', label: 'Needed by', value: (r) => r.neededBy, className: 'nowrap', render: (r) => fmtDate(r.neededBy), csvValue: (r) => r.neededBy },
            { key: 'created', label: 'Submitted', value: (r) => r.createdAt + r.id, className: 'nowrap', render: (r) => fmtDate(r.createdAt), csvValue: (r) => r.createdAt },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            { key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap', render: (r) => {
                const view = viewAction(maskedHref('/requests', r.id), 'View Request', 'Open the full details of this request, including why it is needed.');
                if (!r.open) { return rowActions([view], r.id); }
                const items = [view];
                if (r.status === 'Pending' && r.requesterId !== me) {
                    items.push({ label: 'Approve', title: 'Approve Request', desc: 'Approve this employee request.', onClick: () => attempt(() => approveRequest(r.id), (st) => r.id + ' is now ' + st.toLowerCase() + '.') });
                    items.push({ label: 'Reject', danger: true, title: 'Reject Request', desc: 'Decline this request. The requester sees your reason.', onClick: () => attempt(() => reasonDialog({ title: 'Reject ' + r.id + '?', intro: 'The requester will see this reason.', confirmLabel: 'Reject', run: (n) => rejectRequest(r.id, n) }), r.id + ' rejected.') });
                }
                if (['Approved', 'Waiting for Stock'].includes(r.status)) { items.push({ label: 'Fulfil', title: 'Fulfil Request', desc: 'Assign or issue what was requested.', onClick: () => attempt(() => fulfilRequest(r), (id) => r.id + ' fulfilled (' + id + ').') }); }
                return rowActions(items, r.id);
            } },
        ],
    });
    // The kpi strip and table frame are rendered by app/Views/pages/shared/requests/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
