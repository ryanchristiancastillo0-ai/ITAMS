import { go } from '../../../core/portal.js';
import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { activationActions } from '../../../core/bulkActions.js';
import { getActor } from '../../../services/store.js';
import { badge, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, rowActions, isAdmin, can } from '../../../core/page.js';
import { listEmployees, employeeFacets, employeeSummary, employeeFormData, saveEmployee, setEmployeeActive } from '../../../services/employeeService.js';
import { openEmployeeForm, openClearanceForm } from '../components/organization-dialogs.js';
import { kpiRow, stack, link } from '../components/ui-parts.js';
import { TODAY } from '../../../mock/seed.js';
import { personCell } from '../../../core/avatar.js';
import { maskId, employeeHref, maskedHref } from '../../../core/idMask.js';

const isRealDate = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

export async function mount(root, { ctx }) {
    const admin = can(ctx, 'employees.manage');
    const canClear = can(ctx, 'clearance.initiate');
    let [rows, facets, sum] = await Promise.all([listEmployees(), employeeFacets(), employeeSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Active employees', value: s.active, sub: s.inactive + ' inactive', icon: 'check' },
        { label: 'Holding equipment', value: s.holders, sub: 'Employees with assigned assets', icon: 'box' },
        { label: 'Inactive but holding', value: s.inactiveHolding, sub: s.inactiveHolding ? 'Recover this equipment' : 'None', icon: 'alert', tone: s.inactiveHolding ? 'danger' : '' },
        { label: 'In IT clearance', value: s.clearing, sub: 'Offboarding in progress', icon: 'clock' },
    ]));
    paintKpis(sum);
    async function refresh() { const [r, s] = await Promise.all([listEmployees(), employeeSummary()]); rows = r; table.setRows(r); paintKpis(s); }
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    let importCsv = null;
    if (admin) {
        const fd = await employeeFormData();
        const depts = fd.departments || [];
        importCsv = {
            entity: 'employees', singular: 'employee',
            columns: [
                { key: 'name', label: 'Full name', required: true, example: 'Juan Dela Cruz' },
                { key: 'email', label: 'Work e-mail', required: true, example: 'juan.delacruz@example.com' },
                { key: 'department', label: 'Department', required: true, example: depts[0] ? depts[0].name : 'IT Department', hint: 'an active department name' },
                { key: 'position', label: 'Position', required: true, example: 'IT Support Specialist' },
                { key: 'hireDate', label: 'Hire date', required: true, example: fd.today || '2026-01-15', hint: 'YYYY-MM-DD, today or earlier' },
            ],
            mapRow: (v, { row, seen }) => {
                const email = v.email.toLowerCase();
                const prev = seen.get('email:' + email);
                if (prev) { throw new Error(`“${v.email}” already appears in row ${prev} of this file.`); }
                if (rows.some((r) => (r.email || '').toLowerCase() === email)) { throw new Error(`Another employee already uses the e-mail “${v.email}”.`); }
                if (v.name.length < 2 || v.name.length > 120) { throw new Error('Full name must be 2 to 120 characters.'); }
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150) { throw new Error('Enter a valid work e-mail address.'); }
                const dept = depts.find((d) => d.name.toLowerCase() === v.department.toLowerCase());
                if (!dept) { throw new Error(`Unknown or inactive department “${v.department}”. Use one of: ${depts.map((d) => d.name).join(', ') || 'none available'}.`); }
                if (!v.position || v.position.length > 100) { throw new Error('Position is required (100 characters or fewer).'); }
                if (!/^\d{4}-\d{2}-\d{2}$/.test(v.hireDate) || !isRealDate(v.hireDate)) { throw new Error('Hire date must be a real date in YYYY-MM-DD format.'); }
                if (fd.today && v.hireDate > fd.today) { throw new Error('Hire date cannot be in the future.'); }
                const password = String(v.password || '');
                if (password.length < 8) { throw new Error('Password must be at least 8 characters long.'); }
                if (!/[A-Z]/.test(password)) { throw new Error('Password must include at least 1 uppercase letter.'); }
                if (!/\d/.test(password)) { throw new Error('Password must include at least 1 number.'); }
                seen.set('email:' + email, row);
                return { payload: { name: v.name, email, departmentId: dept.id, position: v.position, hireDate: v.hireDate, password, passwordConfirmation: password }, label: `${v.name} - ${dept.name}` };
            },
            create: (p) => saveEmployee(p),
            onImported: refresh,
        };
    }
    const table = dataTable({
        entity: 'employees', rows,
        importCsv,
        selection: {
            id: (r) => r.id, singular: 'employee', describe: (r) => r.name + ' (' + maskId(r.id) + ')',
            actions: activationActions({
                canManage: admin, noun: 'employees', singular: 'employee', id: (r) => r.id, label: (r) => r.name, isActive: (r) => r.active, setActive: setEmployeeActive, refresh,
                blocked: (r, active) => {
                    if (active) { return null; }
                    const me = getActor();
                    if (me && me.id === r.id) { return 'You cannot deactivate your own account.'; }
                    if (r.held) { return 'Still holds ' + r.held + ' item' + (r.held > 1 ? 's' : '') + ' — return or transfer through IT Clearance first.'; }
                    if (r.contactFor) { return 'Is the contact person for ' + r.contactFor + ' shared item' + (r.contactFor > 1 ? 's' : '') + '.'; }
                    return null;
                },
                deactivateText: 'These employees will be marked inactive. Employees who still hold equipment are skipped and listed. Records and history are preserved.',
                activateText: 'These employees will be marked active again.',
            }),
        },
        csvName: `itams-employees-${TODAY}.csv`, searchPlaceholder: 'Search name, ID, e-mail, position…',
        searchText: (r) => [maskId(r.id), r.name, r.email, r.position, r.department].join(' '), defaultSort: { key: 'name', dir: 'asc' }, pageSize: 10,
        initialQuery: new URLSearchParams(location.search).get('q') || '',
        filters: [
            { key: 'department', label: 'Department', options: facets.departments, get: (r) => r.department },
            { key: 'status', label: 'Status', options: facets.statuses, get: (r) => r.status },
            { key: 'holding', label: 'Equipment', options: ['Holds equipment', 'None'], get: (r) => (r.held ? 'Holds equipment' : 'None') },
        ],
        columns: [
            { key: 'id', label: 'ID', value: (r) => maskId(r.id), className: 'nowrap', render: (r) => link(employeeHref(r.id), maskId(r.id)) },
            { key: 'name', label: 'Employee', value: (r) => r.name, render: (r) => personCell(r.name, r.position, r.avatarUrl) },
            { key: 'position', label: 'Position', value: (r) => r.position, hidden: true },
            { key: 'department', label: 'Department', value: (r) => r.department },
            { key: 'email', label: 'E-mail', value: (r) => r.email, className: 'nowrap' },
            { key: 'hire', label: 'Hired', value: (r) => r.hireDate, className: 'nowrap', render: (r) => fmtDate(r.hireDate), csvValue: (r) => r.hireDate },
            { key: 'held', label: 'Equipment', value: (r) => r.held, className: 'nowrap num', render: (r) => (r.held ? h('a', { class: 'row-link', href: '/assignments?q=' + encodeURIComponent(r.name), text: r.held + ' item' + (r.held > 1 ? 's' : '') }) : '—'), csvValue: (r) => r.held },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            {
                key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                render: (r) => {
                    const items = [];
                    if (admin) { items.push({ label: 'Edit', title: 'Edit Employee', desc: 'Update this employee\'s details.', onClick: () => attempt(() => openEmployeeForm(r), r.name + ' updated.') }); }
                    // IT Staff: read-only View to verify employee legitimacy (no edit, no manage permissions).
                    // Links to the employee detail page which is authorized by employees.directory.view.
                    if (!admin) { items.push({ label: 'View', href: employeeHref(r.id), title: 'View ' + r.name, desc: 'View employee details and assigned equipment.' }); }
                    if (r.clearance) { return rowActions([...items, { label: 'Clearance', title: 'View Clearance', desc: 'Go to this employee\'s clearance.', onClick: () => { go(maskedHref('/organization/clearance', r.clearance)); } }], r.name); }
                    if (r.active && r.held && canClear) { items.push({ label: 'Start clearance', title: 'Start Clearance', desc: 'Begin the offboarding clearance for this employee.', onClick: () => attempt(() => openClearanceForm({ employeeId: r.id }), (id) => 'Clearance ' + id + ' scheduled.') }); }
                    else if (admin && r.active && !r.held) { items.push({ label: 'Deactivate', danger: true, title: 'Deactivate Employee', desc: 'They can no longer be assigned equipment. History is kept.', onClick: async () => {
                        if (!(await confirmDialog({ title: 'Deactivate ' + r.name + '?', message: 'They can no longer be assigned equipment. Their history is kept.', confirmLabel: 'Deactivate', tone: 'danger' }))) { return; }
                        attempt(() => setEmployeeActive(r.id, false).then(() => true), r.name + ' deactivated.');
                    } }); }
                    else if (admin && !r.active) { items.push({ label: 'Reactivate', title: 'Reactivate Employee', desc: 'Allow equipment to be assigned to this employee again.', onClick: () => attempt(() => setEmployeeActive(r.id, true).then(() => true), r.name + ' reactivated.') }); }
                    return items.length ? rowActions(items, r.name) : '—';
                },
            },
        ],
    });
    if (admin) { setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openEmployeeForm(), (id) => 'Employee ' + id + ' added.') }, icon('plus', 16), 'Add employee')); }
    // The kpi strip and table frame are rendered by app/Views/pages/shared/organization/employees/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
