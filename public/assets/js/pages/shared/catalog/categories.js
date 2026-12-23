import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { formModal } from '../../../core/form.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { activationActions } from '../../../core/bulkActions.js';
import { badge } from '../../../core/ui.js';
import { setHeaderActions, rowActions, isAdmin, can } from '../../../core/page.js';
import { listCategories, saveCategory, setCategoryActive } from '../../../services/catalogService.js';
import { TODAY } from '../../../mock/seed.js';

export async function mount(root, { ctx }) {
    const admin = can(ctx, 'products.manage');
    let rows = await listCategories();
    const refresh = async () => { rows = await listCategories(); table.setRows(rows); };

    function openForm(row) {
        const f = formModal({
            title: row ? 'Edit category' : 'Add category', submitLabel: row ? 'Save changes' : 'Add category', size: 'sm',
            fields: [
                { name: 'name', label: 'Category name', required: true, maxlength: 60, value: row && row.name },
                {
                    name: 'tracking', label: 'Tracking type', type: 'select', required: true, value: row ? row.trackingRaw : 'individual', disabled: Boolean(row && row.products),
                    options: [{ value: 'individual', label: 'Individual (each unit has an asset tag)' }, { value: 'quantity', label: 'Quantity (counted in stock)' }],
                    help: row && row.products ? 'Fixed because products already use this category.' : 'Individual items are tracked per unit; supplies are tracked by quantity.',
                },
            ],
            onSubmit: async (v) => { await saveCategory({ name: v.name, tracking: row && row.products ? row.trackingRaw : v.tracking }, row ? row.id : null); },
        });
        f.result.then(async (ok) => { if (ok) { await refresh(); toast(row ? 'Category updated.' : 'Category added.'); } });
    }

    async function toggle(row) {
        const next = !row.active;
        if (!next && !(await confirmDialog({ title: 'Deactivate ' + row.name + '?', message: 'It will no longer be offered when adding products. Existing products keep their category.', confirmLabel: 'Deactivate', tone: 'danger' }))) { return; }
        try { await setCategoryActive(row.id, next); await refresh(); toast(next ? 'Category activated.' : 'Category deactivated.'); } catch (e) { toast(e.message, 'danger'); }
    }

    const columns = [
        { key: 'name', label: 'Category', value: (r) => r.name, render: (r) => h('span', { class: 'strong', text: r.name }) },
        { key: 'tracking', label: 'Tracking', value: (r) => r.tracking, className: 'nowrap' },
        { key: 'products', label: 'Products', value: (r) => r.products, className: 'nowrap num' },
        { key: 'activeProducts', label: 'Active products', value: (r) => r.activeProducts, className: 'nowrap num' },
        { key: 'active', label: 'Status', value: (r) => (r.active ? 'Active' : 'Inactive'), className: 'nowrap', render: (r) => badge(r.active ? 'Active' : 'Inactive') },
    ];
    if (admin) {
        columns.push({ key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (r) => rowActions([{ label: 'Edit', title: 'Edit Category', desc: 'Update this category\'s details.', onClick: () => openForm(r) }, r.active ? { label: 'Deactivate', danger: true, title: 'Deactivate Category', desc: 'Stop offering this category when adding products. Existing products keep it.', onClick: () => toggle(r) } : { label: 'Activate', title: 'Activate Category', desc: 'Offer this category again when adding products.', onClick: () => toggle(r) }], r.name) });
    }

    let importCsv = null;
    if (admin) {
        importCsv = {
            entity: 'categories', singular: 'category',
            columns: [
                { key: 'name', label: 'Category name', required: true, example: 'Laptops' },
                { key: 'tracking', label: 'Tracking type', required: true, example: 'Individual', hint: 'Individual or Quantity' },
            ],
            mapRow: (v, { row, seen }) => {
                const key = v.name.toLowerCase();
                const prev = seen.get('name:' + key);
                if (prev) { throw new Error(`“${v.name}” already appears in row ${prev} of this file.`); }
                if (rows.some((r) => r.name.toLowerCase() === key)) { throw new Error(`A category named “${v.name}” already exists.`); }
                const raw = v.tracking.toLowerCase();
                const tracking = raw === 'individual' || raw === 'quantity' ? raw : null;
                if (!tracking) { throw new Error(`Unknown tracking type “${v.tracking}”. Use Individual or Quantity.`); }
                seen.set('name:' + key, row);
                return { payload: { name: v.name, tracking }, label: `${v.name} (${tracking === 'quantity' ? 'Quantity' : 'Individual'})` };
            },
            create: (p) => saveCategory(p),
            onImported: refresh,
        };
    }
    const table = dataTable({
        entity: 'categories', rows, columns,
        selection: {
            id: (r) => r.id, singular: 'category', describe: (r) => r.name,
            actions: activationActions({
                canManage: admin, noun: 'categories', singular: 'category', id: (r) => r.id, label: (r) => r.name, isActive: (r) => r.active, setActive: setCategoryActive, refresh,
                deactivateText: 'Categories that still have active products cannot be deactivated; those will be reported and left unchanged. History is preserved.',
                activateText: 'These categories will be available again when adding products.',
            }),
        }, csvName: `itams-categories-${TODAY}.csv`, searchPlaceholder: 'Search categories…', defaultSort: { key: 'name', dir: 'asc' }, pageSize: 12,
        searchText: (r) => r.name,
        filters: [
            { key: 'tracking', label: 'Tracking', options: ['Individual', 'Quantity'], get: (r) => r.tracking },
            { key: 'status', label: 'Status', options: ['Active', 'Inactive'], get: (r) => (r.active ? 'Active' : 'Inactive') },
        ],
        importCsv,
    });
    if (admin) { setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => openForm(null) }, icon('plus', 16), 'Add category')); }
    // The section frame is rendered by app/Views/pages/shared/catalog/categories/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
