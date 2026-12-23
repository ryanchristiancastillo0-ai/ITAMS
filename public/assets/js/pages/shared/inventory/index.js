import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { badge, plural } from '../../../core/ui.js';
import { productCell } from '../../../core/productImage.js';
import { listInventory, inventoryFacets } from '../../../services/inventoryService.js';
import { listProducts, setProductActive, refreshReference } from '../../../services/catalogService.js';
import { rowActions, viewAction, can, setHeaderActions } from '../../../core/page.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { openProductForm } from '../catalog/product-dialog.js';
import { TODAY } from '../../../mock/seed.js';

export async function mount(root, { ctx }) {
    const [rows, facets] = await Promise.all([listInventory(), inventoryFacets()]);
    const canManage = can(ctx, 'products.manage');
    const qty = (n, r) => n + ' ' + plural(n, r.tracking === 'Individual' ? 'Unit' : r.unit);

    async function refresh() { table.setRows(await listInventory()); }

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
            render: (r) => productCell(r.name, r.category + ' · ' + r.brand, { productId: r.id, href: r.href }),
        },
        { key: 'category', label: 'Category', value: (r) => r.category, hidden: true },
        { key: 'brand', label: 'Brand', value: (r) => r.brand, hidden: true },
        { key: 'tracking', label: 'Tracking', value: (r) => r.tracking, className: 'nowrap' },
        { key: 'available', label: 'Available', value: (r) => r.available, className: 'nowrap num', render: (r) => h('strong', { text: qty(r.available, r) }), csvValue: (r) => r.available },
        { key: 'assigned', label: 'Assigned', value: (r) => (r.assigned === null ? -1 : r.assigned), className: 'nowrap num', render: (r) => (r.assigned === null ? '—' : qty(r.assigned, r)), csvValue: (r) => (r.assigned === null ? '' : r.assigned) },
        { key: 'unit', label: 'Unit', value: (r) => (r.tracking === 'Individual' ? 'Unit' : r.unit), hidden: true },
        { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', csvValue: (r) => (r.active === false ? r.status + ' / Inactive' : r.status), render: (r) => h('span', { class: 'act-group' }, badge(r.status), r.active === false ? badge('Inactive', 'neutral') : null) },
    ];
    if (canManage) {
        columns.push({
            key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (r) => rowActions([
                viewAction(r.href, 'View Inventory', 'Open the inventory record for this product.'),
                { label: 'Edit', title: 'Edit Product', desc: 'Update this product model\'s details.', onClick: () => editRow(r) },
                r.active
                    ? { label: 'Deactivate', danger: true, title: 'Deactivate Product', desc: 'Disable this product without deleting it. Existing inventory and history are kept.', onClick: () => toggleActive(r) }
                    : { label: 'Activate', title: 'Activate Product', desc: 'Offer this product again for receiving and requests.', onClick: () => toggleActive(r) },
            ], r.name),
        });
    }

    const table = dataTable({
        entity: 'products', rows, csvName: `itams-all-inventory-${TODAY}.csv`, searchPlaceholder: 'Search product, brand, category…',
        searchText: (r) => [r.name, r.brand, r.category, r.active === false ? 'Inactive' : 'Active'].join(' '), defaultSort: { key: 'name', dir: 'asc' }, pageSize: 10,
        filters: [
            { key: 'tracking', label: 'Tracking', options: ['Individual', 'Quantity'], get: (r) => r.tracking },
            { key: 'active', label: 'Availability', options: ['Active', 'Inactive'], get: (r) => (r.active === false ? 'Inactive' : 'Active') },
            { key: 'category', label: 'Category', options: facets.categories, get: (r) => r.category },
            { key: 'status', label: 'Status', options: ['In Stock', 'Low Stock', 'Out of Stock'], get: (r) => r.status },
            { key: 'department', label: 'Department', options: facets.departments, get: (r) => r.departments },
            { key: 'location', label: 'Location', options: facets.locations, get: (r) => r.locations },
        ],
        columns,
    });
    if (canManage) {
        setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => { if (await openProductForm(null)) { await refreshReference(); await refresh(); toast('Product added.'); } } }, icon('plus', 16), 'Add product'));
    }
    // The note and table frame are rendered by app/Views/pages/shared/inventory/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
