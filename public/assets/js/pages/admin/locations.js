import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dataTable } from '../../core/dataTable.js';
import { confirmDialog } from '../../core/modal.js';
import { toast } from '../../core/toast.js';
import { setHeaderActions, rowActions, isAdmin } from '../../core/page.js';
import { listLocations, locationFormData, saveLocation, removeLocation, LOCATION_TYPES } from '../../services/orgService.js';
import { openLocationForm } from '../shared/components/organization-dialogs.js';
import { kpiRow } from '../shared/components/ui-parts.js';
import { TODAY } from '../../mock/seed.js';

const withOrder = (list) => list.map((r, i) => ({ ...r, order: i }));

export async function mount(root, { ctx }) {
    const admin = isAdmin(ctx);
    let rows = withOrder(await listLocations());
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (list) => kpis.replaceChildren(kpiRow([
        { label: 'Sites', value: list.filter((r) => r.type === 'Site').length, sub: 'Offices and branches', icon: 'info' },
        { label: 'Locations', value: list.length, sub: 'Floors, rooms and storage areas included', icon: 'box' },
        { label: 'Assets stored', value: list.reduce((n, r) => n + r.assets, 0), sub: 'Equipment with a known location', icon: 'check' },
        { label: 'Supply units', value: list.reduce((n, r) => n + r.supplyUnits, 0), sub: 'Consumables on hand', icon: 'transfers' },
    ]));
    paintKpis(rows);
    async function refresh() { const r = withOrder(await listLocations()); rows = r; table.setRows(r); paintKpis(r); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    const columns = [
        { key: 'order', label: 'Order', value: (r) => r.order, hidden: true, csv: false },
        { key: 'id', label: 'ID', value: (r) => r.id, className: 'nowrap loc-id', render: (r) => h('span', { class: 'mono', text: r.id }) },
        { key: 'name', label: 'Location', value: (r) => r.name, className: 'loc-name', render: (r) => h('span', { class: 'strong loc-tree', style: r.depth ? 'margin-left:' + r.depth * 18 + 'px' : null, text: (r.depth ? '↳ ' : '') + r.name }) },
        { key: 'type', label: 'Type', value: (r) => r.type, className: 'nowrap loc-type' },
        { key: 'parent', label: 'Inside', value: (r) => r.parent, className: 'loc-parent' },
        { key: 'departments', label: 'Departments here', value: (r) => r.departments.join(', '), className: 'loc-departments', render: (r) => r.departments.join(', ') || '—' },
        { key: 'assets', label: 'Assets', value: (r) => r.assets, className: 'nowrap num loc-num', render: (r) => (r.assets ? h('a', { class: 'row-link', href: '/inventory/assets?q=' + encodeURIComponent(r.name), text: String(r.assets) }) : '—'), csvValue: (r) => r.assets },
        { key: 'supplyUnits', label: 'Supply units', value: (r) => r.supplyUnits, className: 'nowrap num loc-num', render: (r) => (r.supplyUnits ? String(r.supplyUnits) : '—') },
    ];
    if (admin) {
        columns.push({ key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap loc-actions', render: (r) => rowActions([
            { label: 'Edit', title: 'Edit Location', desc: 'Update this location\'s details.', onClick: () => attempt(() => openLocationForm(r), r.name + ' updated.') },
            { label: 'Remove', danger: true, title: 'Remove Location', desc: 'Permanently remove this location. Only possible if nothing has ever used it.', onClick: async () => {
                if (!(await confirmDialog({ title: 'Remove ' + r.name + '?', message: 'Only locations that nothing has ever used can be removed. This cannot be undone.', confirmLabel: 'Remove', tone: 'danger' }))) { return; }
                attempt(() => removeLocation(r.id).then(() => true), r.name + ' removed.');
            } },
        ], r.name) });
    }
    let importCsv = null;
    if (admin) {
        const fd = await locationFormData();
        const parents = fd.parents || [];
        importCsv = {
            entity: 'locations', singular: 'location',
            columns: [
                { key: 'name', label: 'Location name', required: true, example: 'Room 204' },
                { key: 'type', label: 'Type', required: true, example: 'Room', hint: LOCATION_TYPES.join(' / ') },
                { key: 'inside', label: 'Inside', example: parents[0] ? parents[0].name : 'Head Office', hint: 'site or floor name; leave blank for a Site' },
            ],
            mapRow: (v, { row, seen }) => {
                const key = v.name.toLowerCase();
                const prev = seen.get('name:' + key);
                if (prev) { throw new Error(`“${v.name}” already appears in row ${prev} of this file.`); }
                if (rows.some((r) => r.name.toLowerCase() === key)) { throw new Error(`A location named “${v.name}” already exists.`); }
                const type = LOCATION_TYPES.find((t) => t.toLowerCase() === v.type.toLowerCase());
                if (!type) { throw new Error(`Unknown type “${v.type}”. Use one of: ${LOCATION_TYPES.join(', ')}.`); }
                let parentId = '';
                if (type !== 'Site') {
                    if (!v.inside) { throw new Error('Inside is required for a ' + type + '.'); }
                    const p = parents.find((x) => x.name.toLowerCase() === v.inside.toLowerCase());
                    if (!p) { throw new Error(`Unknown parent “${v.inside}”. Use one of: ${parents.map((x) => x.name + ' (' + x.type.toLowerCase() + ')').join(', ') || 'none available'}.`); }
                    parentId = p.id;
                }
                seen.set('name:' + key, row);
                return { payload: { name: v.name, type, parentId }, label: `${v.name} (${type})` };
            },
            create: (p) => saveLocation(p),
            onImported: refresh,
        };
    }
    const table = dataTable({
        entity: 'locations', rows, columns, csvName: `itams-locations-${TODAY}.csv`, searchPlaceholder: 'Search location…', searchText: (r) => [r.id, r.name, r.type, r.parent, r.departments.join(' ')].join(' '),
        defaultSort: { key: 'order', dir: 'asc' }, pageSize: 15, filters: [{ key: 'type', label: 'Type', options: LOCATION_TYPES, get: (r) => r.type }], importCsv,
    });
    if (admin) { setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openLocationForm(), (id) => 'Location ' + id + ' added.') }, icon('plus', 16), 'Add location')); }
    // The kpi strip and table frame are rendered by app/Views/pages/admin/locations/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
