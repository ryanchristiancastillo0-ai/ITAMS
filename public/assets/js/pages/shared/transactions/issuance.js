import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate, fmtPeso } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction } from '../../../core/page.js';
import { listIssuances, issuanceFacets, issuanceSummary, issuePending, cancelIssuance } from '../../../services/issuanceService.js';
import { openIssuanceForm, reasonDialog } from '../components/transaction-dialogs.js';
import { kpiRow, stack, link } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

export async function mount(root) {
    const [rows, facets, sum] = await Promise.all([listIssuances(), issuanceFacets(), issuanceSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Pending requests', value: s.pending, sub: 'Waiting to be issued', icon: 'clock' },
        { label: 'Ready to issue', value: s.ready, sub: 'Stock is available', icon: 'check' },
        { label: 'Waiting for stock', value: s.waiting, sub: s.waiting ? 'Reorder or receive stock first' : 'Nothing blocked', icon: 'alert', tone: s.waiting ? 'warning' : '' },
        { label: 'Issued (30 days)', value: s.issued30, sub: 'Completed issuances', icon: 'box' },
    ]));
    paintKpis(sum);

    async function refresh() { const [r, s] = await Promise.all([listIssuances(), issuanceSummary()]); table.setRows(r); paintKpis(s); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    const table = dataTable({
        entity: 'issuances', selection: { id: (r) => r.id, singular: 'issuance', describe: (r) => r.id + ' · ' + r.department }, rows, csvName: `itams-supply-issuance-${TODAY}.csv`, searchPlaceholder: 'Search reference, supply, department, person…',
        searchText: (r) => [r.id, r.summary, r.department, r.recipient, r.purpose].join(' '), defaultSort: { key: 'date', dir: 'desc' }, pageSize: 10,
        filters: [
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'stock', label: 'Stock', options: facets.stock, get: (r) => r.stockState },
            { key: 'department', label: 'Department', options: facets.departments, get: (r) => r.department },
        ],
        columns: [
            { key: 'id', label: 'Reference', value: (r) => r.id, className: 'nowrap', render: (r) => link(maskedHref('/issuance', r.id), r.id) },
            { key: 'date', label: 'Date', value: (r) => (r.issuedAt || r.requestedAt) + r.id, className: 'nowrap', render: (r) => fmtDate(r.issuedAt || r.requestedAt), csvValue: (r) => r.issuedAt || r.requestedAt },
            { key: 'summary', label: 'Supplies', className: 'cell-wide', value: (r) => r.summary, render: (r) => stack(r.summary, r.units + ' unit' + (r.units === 1 ? '' : 's') + ' · ' + r.purpose) },
            { key: 'department', label: 'Department', value: (r) => r.department },
            { key: 'recipient', label: 'Received by', value: (r) => r.recipient },
            { key: 'purpose', label: 'Purpose', value: (r) => r.purpose, hidden: true },
            { key: 'units', label: 'Quantity', value: (r) => r.units, hidden: true },
            { key: 'value', label: 'Value', value: (r) => r.value, className: 'nowrap num', render: (r) => fmtPeso(r.value), csvValue: (r) => r.value.toFixed(2) },
            { key: 'issuedBy', label: 'Issued by', value: (r) => r.issuedBy, hidden: true },
            {
                key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap',
                render: (r) => (r.stockState === 'Waiting for Stock' ? h('span', { class: 'cell-stack' }, badge('Pending'), h('span', { class: 'stock-hint stock-hint--short', text: 'Short: ' + r.short.join(', ') })) : badge(r.status)),
            },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => {
                    if (!r.open) { return rowActions([viewAction(maskedHref('/issuance', r.id), 'View Issuance', 'Open the full record of this issuance.')], r.id); }
                    const items = [];
                    if (r.stockState === 'Ready') {
                        items.push({ label: 'Issue', title: 'Issue Supplies', desc: 'Take these supplies out of stock for the department.', onClick: async () => {
                            if (!(await confirmDialog({ title: 'Issue ' + r.id + '?', message: r.summary + ' (' + r.units + ' unit' + (r.units === 1 ? '' : 's') + ') will be taken from stock for ' + r.department + '.', confirmLabel: 'Issue supplies' }))) { return; }
                            attempt(() => issuePending(r.id).then(() => true), r.id + ' issued. Stock updated.');
                        } });
                    }
                    items.push({ label: 'Cancel', danger: true, title: 'Cancel Issuance', desc: 'Close this request. No stock is taken.', onClick: () => attempt(() => reasonDialog({ title: 'Cancel ' + r.id + '?', intro: 'The request is closed and no stock is taken.', confirmLabel: 'Cancel request', run: (note) => cancelIssuance(r.id, note) }), r.id + ' cancelled.') });
                    return rowActions(items, r.id);
                },
            },
        ],
    });

    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(openIssuanceForm, (res) => (res.status === 'Completed' ? res.id + ' issued. Stock updated.' : res.id + ' saved as a pending request.')) }, icon('plus', 16), 'New issuance'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/transactions/issuance/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
