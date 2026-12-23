import { h } from '../../../core/dom.js';
import { dataTable } from '../../../core/dataTable.js';
import { badge } from '../../../core/ui.js';
import { productCell } from '../../../core/productImage.js';
import { listAssets, assetFacets, archiveAsset } from '../../../services/inventoryService.js';
import { rowActions, viewAction, can } from '../../../core/page.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { openAssetEdit } from './asset-dialog.js';
import { maskedHref } from '../../../core/idMask.js';
import { TODAY } from '../../../mock/seed.js';

export async function mount(root, { ctx }) {
    const [assets, facets] = await Promise.all([listAssets(), assetFacets()]);
    const canEdit = can(ctx, 'inventory.edit');
    const canArchive = can(ctx, 'inventory.archive');

    async function refresh() { table.setRows(await listAssets()); }

    async function edit(a) {
        if (await openAssetEdit(a, facets)) { await refresh(); }
    }

    async function toggleArchive(a) {
        const next = !a.archived;
        const ok = await confirmDialog({
            title: (next ? 'Archive ' : 'Restore ') + a.tag + '?',
            message: next
                ? 'This disables the asset without deleting it. It stays in the inventory record and is excluded from new assignments, transfers, repairs and retirement proposals. You can restore it later.'
                : 'This asset will be active again and available to inventory workflows.',
            confirmLabel: next ? 'Archive asset' : 'Restore asset',
            tone: next ? 'danger' : 'primary',
        });
        if (!ok) { return; }
        try {
            await archiveAsset(a.id, next);
            await refresh();
            toast(next ? 'Asset archived. The record was kept.' : 'Asset restored.');
        } catch (e) { toast(e.message, 'danger'); }
    }

    const columns = [
        { key: 'tag', label: 'Asset Tag', value: (a) => a.tag, className: 'nowrap', render: (a) => h('a', { class: 'mono row-link', href: maskedHref('/inventory/assets', a.tag), text: a.tag }) },
        {
            key: 'name', label: 'Equipment', value: (a) => a.name,
            render: (a) => productCell(a.name, a.category, { productId: a.productId }),
        },
        { key: 'category', label: 'Category', value: (a) => a.category, hidden: true },
        { key: 'serial', label: 'Serial Number', value: (a) => a.serial, className: 'nowrap', render: (a) => h('span', { class: 'mono', text: a.serial || '—' }) },
        { key: 'department', label: 'Department', value: (a) => a.department },
        {
            key: 'holder', label: 'Holder', value: (a) => a.holder, className: 'nowrap',
            render: (a) => a.holder ? h('span', {}, a.holder, a.holderKind === 'department' ? h('span', { class: 'dt-note', text: ' (shared)' }) : null) : '—',
            csvValue: (a) => a.holder ? a.holder + (a.holderKind === 'department' ? ' (shared)' : '') : '',
        },
        { key: 'location', label: 'Location', value: (a) => a.location },
        { key: 'condition', label: 'Condition', value: (a) => a.condition, className: 'nowrap' },
        { key: 'status', label: 'Status', value: (a) => (a.archived ? 'Archived' : a.status), className: 'nowrap', render: (a) => (a.archived ? badge('Archived', 'neutral') : badge(a.status)) },
    ];
    if (canEdit || canArchive) {
        columns.push({
            key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (a) => {
                const items = [viewAction(maskedHref('/inventory/assets', a.tag), 'View Asset', 'Open the full record of this asset.')];
                if (canEdit && !a.archived) { items.push({ label: 'Edit', title: 'Edit Asset', desc: 'Update the serial number, condition, department or location.', onClick: () => edit(a) }); }
                if (canArchive) {
                    items.push(a.archived
                        ? { label: 'Restore', title: 'Restore Asset', desc: 'Make this asset active in inventory workflows again.', onClick: () => toggleArchive(a) }
                        : { label: 'Archive', danger: true, title: 'Archive Asset', desc: 'Disable this asset without deleting it. The record and history are kept.', onClick: () => toggleArchive(a) });
                }
                return rowActions(items, a.tag);
            },
        });
    }

    const table = dataTable({
        entity: 'assets',
        selection: { id: (a) => a.id, singular: 'asset', describe: (a) => a.tag + ' · ' + a.name },
        rows: assets,
        csvName: `itams-individual-assets-${TODAY}.csv`,
        searchPlaceholder: 'Search tag, serial, equipment, holder…',
        searchText: (a) => [a.tag, a.serial, a.name, a.brand, a.holder, a.department, a.location, a.archived ? 'Archived' : a.status].join(' '),
        defaultSort: { key: 'tag', dir: 'asc' },
        pageSize: 10,
        initialQuery: new URLSearchParams(location.search).get('q') || '',
        filters: [
            { key: 'category', label: 'Category', options: facets.categories, get: (a) => a.category },
            { key: 'status', label: 'Status', options: facets.statuses, get: (a) => (a.archived ? 'Archived' : a.status) },
            { key: 'department', label: 'Department', options: facets.departments, get: (a) => a.department },
            { key: 'location', label: 'Location', options: facets.locations, get: (a) => a.location },
        ],
        columns,
    });

    // The kpi strip and table frame are rendered by app/Views/pages/shared/inventory/assets/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
