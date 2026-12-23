import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { formModal } from '../../../core/form.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { activationActions } from '../../../core/bulkActions.js';
import { badge } from '../../../core/ui.js';
import { setHeaderActions, rowActions, isAdmin, can } from '../../../core/page.js';
import { listSuppliers, saveSupplier, setSupplierActive } from '../../../services/catalogService.js';
import { TODAY } from '../../../mock/seed.js';

export async function mount(root, { ctx }) {
    const admin = can(ctx, 'suppliers.manage');
    let rows = await listSuppliers();
    const refresh = async () => { rows = await listSuppliers(); table.setRows(rows); };

    function openForm(row) {
        const f = formModal({
            title: row ? 'Edit supplier' : 'Add supplier', submitLabel: row ? 'Save changes' : 'Add supplier',
            fields: [
                { name: 'name', label: 'Supplier name', required: true, maxlength: 80, value: row && row.name },
                { name: 'contactPerson', label: 'Contact person', required: true, maxlength: 60, value: row && row.contactPerson },
                { name: 'email', label: 'Email', type: 'email', required: true, maxlength: 80, value: row && row.email },
                { name: 'phone', label: 'Phone', required: true, maxlength: 30, value: row && row.phone, pattern: /^[+\d][\d\s()-]{5,}$/, patternMessage: 'Enter a valid phone number.' },
            ],
            onSubmit: async (v) => { await saveSupplier(v, row ? row.id : null); },
        });
        f.result.then(async (ok) => { if (ok) { await refresh(); toast(row ? 'Supplier updated.' : 'Supplier added.'); } });
    }

    async function toggle(row) {
        const next = !row.active;
        if (!next && !(await confirmDialog({ title: 'Deactivate ' + row.name + '?', message: 'It will no longer be offered when receiving deliveries. Past deliveries and assets keep their supplier.', confirmLabel: 'Deactivate', tone: 'danger' }))) { return; }
        try { await setSupplierActive(row.id, next); await refresh(); toast(next ? 'Supplier activated.' : 'Supplier deactivated.'); } catch (e) { toast(e.message, 'danger'); }
    }

    const columns = [
        { key: 'name', label: 'Supplier', value: (r) => r.name, render: (r) => h('span', { class: 'strong', text: r.name }) },
        { key: 'contactPerson', label: 'Contact person', value: (r) => r.contactPerson },
        { key: 'email', label: 'Email', value: (r) => r.email, className: 'nowrap' },
        { key: 'phone', label: 'Phone', value: (r) => r.phone, className: 'nowrap' },
        { key: 'units', label: 'Assets supplied', value: (r) => r.units, className: 'nowrap num' },
        { key: 'active', label: 'Status', value: (r) => (r.active ? 'Active' : 'Inactive'), className: 'nowrap', render: (r) => badge(r.active ? 'Active' : 'Inactive') },
    ];
    if (admin) {
        columns.push({ key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (r) => rowActions([{ label: 'Edit', title: 'Edit Supplier', desc: 'Update this supplier\'s details.', onClick: () => openForm(r) }, r.active ? { label: 'Deactivate', danger: true, title: 'Deactivate Supplier', desc: 'Hide this supplier from new deliveries. Past deliveries keep it.', onClick: () => toggle(r) } : { label: 'Activate', title: 'Activate Supplier', desc: 'Offer this supplier again when receiving deliveries.', onClick: () => toggle(r) }], r.name) });
    }

    let importCsv = null;
    if (admin) {
        importCsv = {
            entity: 'suppliers', singular: 'supplier',
            columns: [
                { key: 'name', label: 'Supplier name', required: true, example: 'Acme Computer Supply' },
                { key: 'contactPerson', label: 'Contact person', required: true, example: 'Maria Santos' },
                { key: 'email', label: 'Email', required: true, example: 'sales@acme.example' },
                { key: 'phone', label: 'Phone', required: true, example: '+63 2 8123 4567' },
            ],
            mapRow: (v, { row, seen }) => {
                const key = v.name.toLowerCase();
                const prev = seen.get('name:' + key);
                if (prev) { throw new Error(`“${v.name}” already appears in row ${prev} of this file.`); }
                if (rows.some((r) => r.name.toLowerCase() === key)) { throw new Error(`A supplier named “${v.name}” already exists.`); }
                if (v.name.length < 2 || v.name.length > 80) { throw new Error('Supplier name must be 2 to 80 characters.'); }
                if (v.contactPerson.length > 60) { throw new Error('Contact person must be 60 characters or fewer.'); }
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email) || v.email.length > 80) { throw new Error('Enter a valid e-mail address (80 characters or fewer).'); }
                if (v.phone.length > 30 || !/^[+\d][\d\s()-]{5,}$/.test(v.phone)) { throw new Error('Enter a valid phone number (30 characters or fewer).'); }
                seen.set('name:' + key, row);
                return { payload: { name: v.name, contactPerson: v.contactPerson, email: v.email, phone: v.phone }, label: `${v.name} · ${v.email}` };
            },
            create: (p) => saveSupplier(p),
            onImported: refresh,
        };
    }
    const table = dataTable({
        entity: 'suppliers', rows, columns,
        selection: {
            id: (r) => r.id, singular: 'supplier', describe: (r) => r.name,
            actions: activationActions({
                canManage: admin, noun: 'suppliers', singular: 'supplier', id: (r) => r.id, label: (r) => r.name, isActive: (r) => r.active, setActive: setSupplierActive, refresh,
                deactivateText: 'These suppliers will no longer be offered when receiving stock. Past receipts and history are preserved.',
                activateText: 'These suppliers will be available again when receiving stock.',
            }),
        }, csvName: `itams-suppliers-${TODAY}.csv`, searchPlaceholder: 'Search supplier or contact…', defaultSort: { key: 'name', dir: 'asc' }, pageSize: 10,
        searchText: (r) => [r.name, r.contactPerson, r.email].join(' '),
        filters: [{ key: 'status', label: 'Status', options: ['Active', 'Inactive'], get: (r) => (r.active ? 'Active' : 'Inactive') }],
        importCsv,
    });
    if (admin) { setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => openForm(null) }, icon('plus', 16), 'Add supplier')); }
    // The kpi strip and table frame are rendered by app/Views/pages/shared/catalog/suppliers/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
