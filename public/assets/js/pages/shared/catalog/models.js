import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { activationActions } from '../../../core/bulkActions.js';
import { badge, plural } from '../../../core/ui.js';
import { productCell } from '../../../core/productImage.js';
import { setHeaderActions, rowActions, isAdmin, can } from '../../../core/page.js';
import { listProducts, productFormData, saveProduct, setProductActive } from '../../../services/catalogService.js';
import { TODAY } from '../../../mock/seed.js';
import { openProductForm } from './product-dialog.js';

export async function mount(root, { ctx }) {
    const admin = can(ctx, 'products.manage');
    let formData = await productFormData();

    async function refresh() { rows = await listProducts(); table.setRows(rows); }

    async function openForm(row) { if (await openProductForm(row)) { await refresh(); } }

    async function toggle(row) {
        const next = !row.active;
        if (!next && !(await confirmDialog({ title: 'Deactivate ' + row.name + '?', message: 'It will no longer be offered for new receiving or requests. Existing inventory and history are kept.', confirmLabel: 'Deactivate', tone: 'danger' }))) { return; }
        try { await setProductActive(row.id, next); await refresh(); toast(next ? 'Product activated.' : 'Product deactivated.'); } catch (e) { toast(e.message, 'danger'); }
    }

    const columns = [
        { key: 'name', label: 'Product', value: (r) => r.name, render: (r) => productCell(r.name, r.modelNumber ? 'Model ' + r.modelNumber : r.brand, { productId: r.id }) },
        { key: 'brand', label: 'Brand', value: (r) => r.brand, hidden: true },
        { key: 'modelNumber', label: 'Model number', value: (r) => r.modelNumber, hidden: true },
        { key: 'category', label: 'Category', value: (r) => r.category },
        { key: 'tracking', label: 'Tracking', value: (r) => r.tracking, className: 'nowrap' },
        { key: 'onHand', label: 'On hand', value: (r) => r.onHand, className: 'nowrap num', render: (r) => r.onHand + ' ' + plural(r.onHand, r.tracking === 'Individual' ? 'Unit' : r.unit) },
        { key: 'dataBearing', label: 'Data-bearing', value: (r) => (r.dataBearing ? 'Yes' : 'No'), className: 'nowrap', render: (r) => (r.dataBearing ? 'Yes' : '—') },
        { key: 'active', label: 'Status', value: (r) => (r.active ? 'Active' : 'Inactive'), className: 'nowrap', render: (r) => badge(r.active ? 'Active' : 'Inactive') },
    ];
    if (admin) {
        columns.push({ key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (r) => rowActions([{ label: 'Edit', title: 'Edit Product', desc: 'Update this product\'s details.', onClick: () => openForm(r) }, r.active ? { label: 'Deactivate', danger: true, title: 'Deactivate Product', desc: 'Stop offering this product for new receiving or requests. History is kept.', onClick: () => toggle(r) } : { label: 'Activate', title: 'Activate Product', desc: 'Offer this product again for receiving and requests.', onClick: () => toggle(r) }], r.name) });
    }

    let rows = await listProducts();
    let importCsv = null;
    if (admin) {
        formData = await productFormData();
        const activeCats = (formData.categories || []).filter((c) => c.active);
        importCsv = {
            entity: 'products', singular: 'product',
            columns: [
                { key: 'category', label: 'Category', required: true, example: activeCats[0] ? activeCats[0].name : 'Laptops', hint: 'an active category name' },
                { key: 'name', label: 'Product name', required: true, example: 'ThinkPad E14' },
                { key: 'brand', label: 'Brand', required: true, example: 'Lenovo' },
                { key: 'modelNumber', label: 'Model number', example: '21JK0001PH' },
                { key: 'unit', label: 'Unit of measurement', example: 'Bottle', hint: 'required for quantity-tracked categories' },
                { key: 'minStock', label: 'Minimum stock', example: '0', hint: 'whole number, quantity categories only' },
                { key: 'unitCost', label: 'Unit cost', example: '45990.00', hint: 'zero or more' },
                { key: 'warrantyMonths', label: 'Warranty (months)', example: '12', hint: '0–120, individual categories only' },
                { key: 'dataBearing', label: 'Data-bearing (Yes/No)', example: 'No', hint: 'individual categories only' },
            ],
            mapRow: (v, { row, seen }) => {
                const key = v.name.toLowerCase();
                const prev = seen.get('name:' + key);
                if (prev) { throw new Error(`“${v.name}” already appears in row ${prev} of this file.`); }
                if (rows.some((r) => r.name.toLowerCase() === key)) { throw new Error(`A product named “${v.name}” already exists.`); }
                const cat = activeCats.find((c) => c.name.toLowerCase() === v.category.toLowerCase());
                if (!cat) { throw new Error(`Unknown or inactive category “${v.category}”. Use one of: ${activeCats.map((c) => c.name).join(', ') || 'none available'}.`); }
                if (v.name.length < 2 || v.name.length > 150) { throw new Error('Product name must be 2 to 150 characters.'); }
                if (v.brand.length > 40) { throw new Error('Brand must be 40 characters or fewer.'); }
                if (v.modelNumber.length > 40) { throw new Error('Model number must be 40 characters or fewer.'); }
                let unitCost = 0;
                if (v.unitCost !== '') {
                    unitCost = Number(v.unitCost);
                    if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 100000000) { throw new Error('Unit cost must be a number from 0 to 100000000.'); }
                }
                const individual = cat.tracking === 'individual';
                let unit = '', minStock = 0, warranty = 0, dataBearing = false;
                if (individual) {
                    if (v.warrantyMonths !== '') {
                        warranty = Number(v.warrantyMonths);
                        if (!Number.isInteger(warranty) || warranty < 0 || warranty > 120) { throw new Error('Warranty must be a whole number of months from 0 to 120.'); }
                    }
                    if (v.dataBearing !== '') {
                        const raw = v.dataBearing.toLowerCase();
                        if (['yes', 'y', 'true', '1'].includes(raw)) { dataBearing = true; }
                        else if (!['no', 'n', 'false', '0'].includes(raw)) { throw new Error('Data-bearing must be Yes or No.'); }
                    }
                } else {
                    unit = v.unit;
                    if (!unit) { throw new Error(`Unit of measurement is required for quantity-tracked category “${cat.name}”.`); }
                    if (unit.length > 20) { throw new Error('Unit of measurement must be 20 characters or fewer.'); }
                    if (v.minStock !== '') {
                        minStock = Number(v.minStock);
                        if (!Number.isInteger(minStock) || minStock < 0 || minStock > 100000) { throw new Error('Minimum stock must be a whole number from 0 to 100000.'); }
                    }
                }
                seen.set('name:' + key, row);
                return {
                    payload: { categoryId: cat.id, name: v.name, brand: v.brand, modelNumber: v.modelNumber, unit: individual ? '' : unit, minStock: individual ? 0 : minStock, unitCost, warrantyMonths: individual ? warranty : 0, dataBearing: individual ? dataBearing : false, specs: {} },
                    label: `${v.name} (${v.brand}) · ${cat.name}`,
                };
            },
            create: (p) => saveProduct(p),
            onImported: refresh,
        };
    }
    const table = dataTable({
        entity: 'products', rows, columns,
        selection: {
            id: (r) => r.id, singular: 'product', describe: (r) => r.name + (r.brand ? ' (' + r.brand + ')' : ''),
            actions: activationActions({
                canManage: admin, noun: 'product models', singular: 'product model', id: (r) => r.id, label: (r) => r.name, isActive: (r) => r.active, setActive: setProductActive, refresh,
                deactivateText: 'These products will no longer be offered for new receiving or requests. Existing inventory and history are preserved.',
                activateText: 'These products will be available again for receiving and requests.',
            }),
        }, csvName: `itams-product-models-${TODAY}.csv`, searchPlaceholder: 'Search product, brand, model…', defaultSort: { key: 'name', dir: 'asc' }, pageSize: 10,
        searchText: (r) => [r.name, r.brand, r.modelNumber, r.category].join(' '),
        filters: [
            { key: 'category', label: 'Category', options: formData.categories.map((c) => c.name), get: (r) => r.category },
            { key: 'tracking', label: 'Tracking', options: ['Individual', 'Quantity'], get: (r) => r.tracking },
            { key: 'status', label: 'Status', options: ['Active', 'Inactive'], get: (r) => (r.active ? 'Active' : 'Inactive') },
        ],
        importCsv,
    });
    if (admin) { setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => openForm(null) }, icon('plus', 16), 'Add product')); }
    // The kpi strip and table frame are rendered by app/Views/pages/shared/catalog/models/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
