import { h } from '../../../core/dom.js';
import { dataTable } from '../../../core/dataTable.js';
import { fmtDate } from '../../../core/ui.js';
import { listMovements } from '../../../services/supplyService.js';
import { rowActions, viewAction } from '../../../core/page.js';
import { maskedHref } from '../../../core/idMask.js';
import { TODAY } from '../../../mock/seed.js';

export async function mount(root) {
    const rows = await listMovements();
    const uniq = (k) => [...new Set(rows.map((r) => r[k]))].sort();
    const signed = (n) => (n > 0 ? '+' + n : String(n));
    const table = dataTable({
        entity: 'movements', selection: { id: (r) => r.id, singular: 'movement', describe: (r) => r.id + ' · ' + r.product }, rows, csvName: `itams-stock-movements-${TODAY}.csv`, searchPlaceholder: 'Search product, reference, note…',
        searchText: (m) => [m.product, m.reference, m.note, m.location, m.type].join(' '), defaultSort: { key: 'date', dir: 'desc' }, pageSize: 12,
        filters: [
            { key: 'type', label: 'Type', options: uniq('type'), get: (m) => m.type },
            { key: 'category', label: 'Category', options: uniq('category'), get: (m) => m.category },
            { key: 'location', label: 'Location', options: uniq('location'), get: (m) => m.location },
        ],
        columns: [
            { key: 'date', label: 'Date', value: (m) => m.date + m.id, className: 'nowrap', render: (m) => fmtDate(m.date), csvValue: (m) => m.date },
            { key: 'reference', label: 'Reference', value: (m) => m.reference, className: 'nowrap', render: (m) => h('span', { class: 'mono', text: m.reference }) },
            { key: 'product', label: 'Product', value: (m) => m.product, render: (m) => h('a', { class: 'row-link', href: maskedHref('/inventory/supplies', m.productId), text: m.product }) },
            { key: 'category', label: 'Category', value: (m) => m.category, hidden: true },
            { key: 'type', label: 'Type', value: (m) => m.type, className: 'nowrap' },
            { key: 'location', label: 'Location', value: (m) => m.location },
            { key: 'qty', label: 'Change', value: (m) => m.qty, className: 'nowrap num', render: (m) => h('strong', { class: m.qty < 0 ? 'qty-out' : 'qty-in', text: signed(m.qty) }) },
            { key: 'before', label: 'Before', value: (m) => m.before, className: 'nowrap num' },
            { key: 'after', label: 'After', value: (m) => m.after, className: 'nowrap num' },
            { key: 'note', label: 'Note', value: (m) => m.note },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (m) => rowActions([viewAction(maskedHref('/inventory/supplies', m.productId), 'View Product', 'Open the supply record for this product. Stock movements are an immutable ledger and cannot be edited or deleted.')], m.id),
            },
        ],
    });
    // The note and table frame are rendered by app/Views/pages/shared/inventory/movements/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
