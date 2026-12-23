import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dataTable } from '../../core/dataTable.js';
import { confirmDialog } from '../../core/modal.js';
import { toast } from '../../core/toast.js';
import { badge } from '../../core/ui.js';
import { setHeaderActions, rowActions, isAdmin } from '../../core/page.js';
import { listDepartments, departmentFormData, saveDepartment, setDepartmentActive } from '../../services/orgService.js';
import { openDepartmentForm } from '../shared/components/organization-dialogs.js';
import { kpiRow } from '../shared/components/ui-parts.js';
import { TODAY } from '../../mock/seed.js';

const count = (n, href, text) => (n ? h('a', { class: 'row-link', href, text }) : '—');

export async function mount(root, { ctx }) {
    const admin = isAdmin(ctx);
    let rows = await listDepartments();
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (list) => kpis.replaceChildren(kpiRow([
        { label: 'Active departments', value: list.filter((r) => r.active).length, sub: list.filter((r) => !r.active).length + ' inactive', icon: 'check' },
        { label: 'Active employees', value: list.reduce((n, r) => n + r.employees, 0), sub: 'Across all departments', icon: 'info' },
        { label: 'Assets owned', value: list.reduce((n, r) => n + r.assets, 0), sub: 'Excluding retired equipment', icon: 'box' },
        { label: 'Shared items in use', value: list.reduce((n, r) => n + r.shared, 0), sub: 'Held by a department, not a person', icon: 'transfers' },
    ]));
    paintKpis(rows);
    async function refresh() { const r = await listDepartments(); rows = r; table.setRows(r); paintKpis(r); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    const columns = [
        { key: 'id', label: 'ID', value: (r) => r.id, className: 'nowrap', render: (r) => h('span', { class: 'mono', text: r.id }) },
        { key: 'name', label: 'Department', value: (r) => r.name, render: (r) => h('span', { class: 'strong', text: r.name }) },
        { key: 'floor', label: 'Default floor', value: (r) => r.floor },
        { key: 'employees', label: 'Employees', value: (r) => r.employees, className: 'nowrap num', render: (r) => count(r.employees, '/organization/employees?q=' + encodeURIComponent(r.name), String(r.employees)), csvValue: (r) => r.employees },
        { key: 'assets', label: 'Assets owned', value: (r) => r.assets, className: 'nowrap num', render: (r) => count(r.assets, '/inventory/assets?q=' + encodeURIComponent(r.name), String(r.assets)), csvValue: (r) => r.assets },
        { key: 'held', label: 'Items in use', value: (r) => r.held, className: 'nowrap num', render: (r) => String(r.held) },
        { key: 'shared', label: 'Shared items', value: (r) => r.shared, className: 'nowrap num' },
        { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
    ];
    if (admin) {
        columns.push({ key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap', render: (r) => rowActions([
            { label: 'Edit', title: 'Edit Department', desc: 'Update this department\'s details.', onClick: () => attempt(() => openDepartmentForm(r), r.name + ' updated.') },
            r.active ? { label: 'Deactivate', danger: true, title: 'Deactivate Department', desc: 'Stop offering it for new employees and assets. History is kept.', onClick: async () => {
                if (!(await confirmDialog({ title: 'Deactivate ' + r.name + '?', message: 'It is no longer offered for new employees or assets. History is kept.', confirmLabel: 'Deactivate', tone: 'danger' }))) { return; }
                attempt(() => setDepartmentActive(r.id, false).then(() => true), r.name + ' deactivated.');
            } } : { label: 'Activate', title: 'Activate Department', desc: 'Offer this department again for new employees and assets.', onClick: () => attempt(() => setDepartmentActive(r.id, true).then(() => true), r.name + ' activated.') },
        ], r.name) });
    }
    let importCsv = null;
    if (admin) {
        const fd = await departmentFormData();
        const floors = fd.floors || [];
        importCsv = {
            entity: 'departments', singular: 'department',
            columns: [
                { key: 'name', label: 'Department name', required: true, example: 'Finance' },
                { key: 'floor', label: 'Default floor', example: floors[0] ? floors[0].name : '2nd Floor', hint: 'optional; must match an existing floor' },
            ],
            mapRow: (v, { row, seen }) => {
                const key = v.name.toLowerCase();
                const prev = seen.get('name:' + key);
                if (prev) { throw new Error(`“${v.name}” already appears in row ${prev} of this file.`); }
                if (rows.some((r) => r.name.toLowerCase() === key)) { throw new Error(`A department named “${v.name}” already exists.`); }
                seen.set('name:' + key, row);
                let floorId = '';
                if (v.floor) {
                    const f = floors.find((x) => x.name.toLowerCase() === v.floor.toLowerCase());
                    if (!f) { throw new Error(`Unknown floor “${v.floor}”. Use one of: ${floors.map((x) => x.name).join(', ') || 'none available'}.`); }
                    floorId = f.id;
                }
                return { payload: { name: v.name, floorId }, label: v.name + (v.floor ? ' · ' + v.floor : '') };
            },
            create: (p) => saveDepartment(p),
            onImported: refresh,
        };
    }
    const table = dataTable({
        entity: 'departments', rows, columns, csvName: `itams-departments-${TODAY}.csv`, searchPlaceholder: 'Search department…', searchText: (r) => [r.id, r.name, r.floor].join(' '),
        defaultSort: { key: 'name', dir: 'asc' }, pageSize: 10, filters: [{ key: 'status', label: 'Status', options: ['Active', 'Inactive'], get: (r) => r.status }], importCsv,
    });
    if (admin) { setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openDepartmentForm(), (id) => 'Department ' + id + ' added.') }, icon('plus', 16), 'Add department')); }
    // The kpi strip and table frame are rendered by app/Views/pages/admin/departments/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
