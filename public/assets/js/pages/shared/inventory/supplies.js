import { h } from '../../../core/dom.js';
import { dataTable } from '../../../core/dataTable.js';
import { badge } from '../../../core/ui.js';
import { productCell } from '../../../core/productImage.js';
import { can, rowActions, viewAction } from '../../../core/page.js';
import { confirmDialog } from '../../../core/modal.js';
import { openIssuanceForm } from '../components/transaction-dialogs.js';
import { toast } from '../../../core/toast.js';
import { listSupplies, supplyFacets } from '../../../services/supplyService.js';
import { listProducts, setProductActive, refreshReference } from '../../../services/catalogService.js';
import { openProductForm } from '../catalog/product-dialog.js';
import { maskedHref } from '../../../core/idMask.js';
import { TODAY } from '../../../mock/seed.js';

export async function mount(root, { ctx }) {
    const [rows, facets] = await Promise.all([listSupplies(), supplyFacets()]);
    const canManage = can(ctx, 'products.manage');

    async function refresh() { table.setRows(await listSupplies()); }

    async function editRow(r) {
        const products = await listProducts();
        const row = products.find((p) => p.id === r.id);
        if (!row) { toast('Product model not found.', 'danger'); return; }
        if (await openProductForm(row)) { await refresh(); }
    }

    async function toggleActive(r) {
        const next = !r.active;
        if (!next && !(await confirmDialog({ title: 'Deactivate ' + r.name + '?', message: 'It will no longer be offered for new receiving or requests. Existing inventory and history are kept.', confirmLabel: 'Deactivate', tone: 'danger' }))) { return; }
        try {
            await setProductActive(r.id, next);
            await refreshReference();
            await refresh();
            toast(next ? 'Product activated.' : 'Product deactivated.');
        } catch (e) { toast(e.message, 'danger'); }
    }

    const columns = [
        {
            key: 'name', label: 'Product', value: (r) => r.name,
            render: (r) => productCell(r.name, r.category + ' · ' + r.brand, { productId: r.id, href: maskedHref('/inventory/supplies', r.id) }),
        },
        { key: 'category', label: 'Category', value: (r) => r.category, hidden: true },
        { key: 'brand', label: 'Brand', value: (r) => r.brand, hidden: true },
        { key: 'unit', label: 'Unit', value: (r) => r.unit, className: 'nowrap' },
        { key: 'qty', label: 'On hand', value: (r) => r.qty, className: 'nowrap num', render: (r) => h('strong', { text: String(r.qty) }) },
        { key: 'min', label: 'Minimum', value: (r) => r.min, className: 'nowrap num' },
        { key: 'status', label: 'Status', value: (r) => (r.active === false ? 3 : r.qty === 0 ? 2 : r.status === 'Low Stock' ? 1 : 0), csvValue: (r) => (r.active === false ? r.status + ' / Inactive' : r.status), className: 'nowrap', render: (r) => h('span', { class: 'act-group' }, badge(r.status), r.active === false ? badge('Inactive', 'neutral') : null) },
        { key: 'locations', label: 'Stored at', value: (r) => r.locations.join(', '), render: (r) => r.locations.length ? r.locations.join(', ') : 'No stock', csvValue: (r) => r.locations.join('; ') },
    ];
    if (canManage) {
        columns.push({
            key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (r) => rowActions([
                viewAction(maskedHref('/inventory/supplies', r.id), 'View Supply', 'Open the full record of this supply.'),
                { label: 'Edit', title: 'Edit Supply', desc: 'Update this supply\'s product details and minimum stock.', onClick: () => editRow(r) },
                r.active
                    ? { label: 'Deactivate', danger: true, title: 'Deactivate Supply', desc: 'Disable this supply without deleting it. Existing stock, history and records are kept.', onClick: () => toggleActive(r) }
                    : { label: 'Activate', title: 'Activate Supply', desc: 'Offer this supply again for receiving and requests.', onClick: () => toggleActive(r) },
            ], r.name),
        });
    }

    const table = dataTable({
        entity: 'supplies',
        selection: {
            id: (r) => r.id, singular: 'supply', describe: (r) => r.name,
            actions: can(ctx, 'assignments.create') ? [{
                key: 'issue', label: 'Issue selected', confirmLabel: 'Continue',
                title: (n) => 'Issue ' + n + ' selected ' + (n === 1 ? 'supply' : 'supplies') + '?',
                message: 'Next you enter the department, recipient and a quantity for each item. Selecting supplies does not change stock; nothing is deducted until you save an issuance with “Issue now” ticked.',
                eligibility: (r) => (!r.active ? 'This product is inactive.' : r.qty <= 0 ? 'No stock on hand.' : null),
                // Opens the standard issuance form pre-filled with the selected products (quantity 1 each, “Issue now” OFF by default).
                open: async (rows) => {
                    const res = await openIssuanceForm({ lines: rows.map((r) => ({ productId: r.id, qty: 1 })), issueNow: false });
                    if (!res) { return null; }
                    toast('Issuance ' + res.id + (res.status === 'Completed' ? ' issued.' : ' saved as pending.'));
                    table.setRows(await listSupplies());
                    return { done: rows.map((r) => r.id), failed: [], silent: true };
                },
            }] : [],
        },
        rows,
        csvName: `itams-consumable-supplies-${TODAY}.csv`,
        searchPlaceholder: 'Search supply, brand, category…',
        searchText: (r) => [r.name, r.brand, r.category, r.locations.join(' '), r.active === false ? 'Inactive' : 'Active'].join(' '),
        defaultSort: { key: 'status', dir: 'desc' },
        pageSize: 10,
        filters: [
            { key: 'category', label: 'Category', options: facets.categories, get: (r) => r.category },
            { key: 'active', label: 'Availability', options: ['Active', 'Inactive'], get: (r) => (r.active === false ? 'Inactive' : 'Active') },
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'location', label: 'Location', options: facets.locations, get: (r) => r.locations },
        ],
        columns,
    });
    // The kpi strip and table frame are rendered by app/Views/pages/shared/inventory/supplies/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
