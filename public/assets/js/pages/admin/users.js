import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dataTable } from '../../core/dataTable.js';
import { confirmDialog } from '../../core/modal.js';
import { toast } from '../../core/toast.js';
import { activationActions } from '../../core/bulkActions.js';
import { badge, fmtDate } from '../../core/ui.js';
import { setHeaderActions, rowActions } from '../../core/page.js';
import { listUsers, userSummary, userFormData, createUser, setUserActive, ROLES } from '../../services/userService.js';
import { kpiRow, stack } from '../shared/components/ui-parts.js';
import { openUserForm, openUserDetails, openEditUserForm } from './components/user-dialogs.js';
import { TODAY } from '../../mock/seed.js';
import { personCell } from '../../core/avatar.js';
import { maskId, resolveRecord } from '../../core/idMask.js';

export async function mount(root) {
    const [rows, sum] = await Promise.all([listUsers(), userSummary()]);
    const kpis = root.querySelector('[data-slot="kpis"]');
    const paintKpis = (s) => kpis.replaceChildren(kpiRow([
        { label: 'Active accounts', value: s.active, sub: s.inactive + ' inactive', icon: 'check' },
        { label: 'Administrators', value: s.admins, sub: 'Full management access', icon: 'info' },
        { label: 'IT staff', value: s.staff, sub: 'Daily operations', icon: 'box' },
        { label: 'Employees', value: s.employees, sub: 'Self-service access', icon: 'transfers' },
    ]));
    paintKpis(sum);
    const refresh = async () => { const [r, s] = await Promise.all([listUsers(), userSummary()]); table.setRows(r); paintKpis(s); };
    const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { await refresh(); toast(typeof message === 'function' ? message(out) : message); } } catch (e) { toast(e.message, 'danger'); } };

    // Deep link: /admin/system/users?view=<maskedId> opens the matching account modal (masked, not the raw ID).
    const VIEW_KEY = 'view';
    const viewParam = () => new URLSearchParams(location.search).get(VIEW_KEY);
    const setViewParam = (id) => {
        const u = new URL(location.href);
        if (id) { u.searchParams.set(VIEW_KEY, maskId(id)); } else { u.searchParams.delete(VIEW_KEY); }
        history.replaceState(null, '', u.pathname + u.search + u.hash);
    };
    const openView = async (row) => {
        setViewParam(row.id);
        await openUserDetails(row);
        if (viewParam() === maskId(row.id)) { setViewParam(null); }
    };

    const roleAliases = { admin: 'admin', administrator: 'admin', 'it staff': 'it_staff', it_staff: 'it_staff', 'it-staff': 'it_staff', employee: 'employee' };
    const importCsv = {
        entity: 'users', singular: 'account',
        columns: [
            { key: 'employee', label: 'Employee ID or e-mail', required: true, example: 'P-80521f', hint: 'masked employee ID or e-mail of an active employee who has no account yet' },
            { key: 'role', label: 'Role', required: true, example: 'Employee', hint: 'Administrator, IT Staff or Employee' },
        ],
        mapRow: async (v, { row, seen }) => {
            const fd = await userFormData();
            const key = String(v.employee || '').trim().toLowerCase();
            const emp = fd.employees.find((e) => e.id.toLowerCase() === key || maskId(e.id).toLowerCase() === key || (e.email || '').toLowerCase() === key);
            if (!emp) { throw new Error(`No active employee without an account matches “${v.employee}”. Use their employee ID or e-mail.`); }
            const dup = seen.get('emp:' + emp.id);
            if (dup) { throw new Error(`The employee in row ${dup} already has an account or is listed again here.`); }
            const role = roleAliases[v.role.toLowerCase().replace(/\s+/g, ' ')] || roleAliases[v.role.toLowerCase()];
            if (!ROLES[role]) { throw new Error(`Unknown role “${v.role}”. Use Administrator, IT Staff or Employee.`); }
            seen.set('emp:' + emp.id, row);
            return { payload: { employeeId: emp.id, role }, label: `${emp.name} · ${ROLES[role]}` };
        },
        create: (p) => createUser(p),
        onImported: refresh,
    };
    const table = dataTable({
        entity: 'accounts', rows,
        importCsv,
        selection: {
            id: (r) => r.id, singular: 'account', describe: (r) => r.name + ' (' + maskId(r.id) + ')',
            actions: activationActions({
                noun: 'accounts', singular: 'account', id: (r) => r.id, label: (r) => r.name, isActive: (r) => r.active, setActive: setUserActive, refresh,
                blocked: (r, active) => (active ? null : r.self ? 'You cannot deactivate your own account.' : null),
                deactivateText: 'These people can no longer sign in. The last active administrator is always protected and will be skipped. History is preserved.',
                activateText: 'These people will be able to sign in again.',
            }),
        },
        csvName: `itams-users-${TODAY}.csv`, searchPlaceholder: 'Search name, e-mail, role…',
        searchText: (r) => [maskId(r.id), maskId(r.employeeId), r.name, r.email, r.roleLabel, r.department].join(' '), defaultSort: { key: 'name', dir: 'asc' }, pageSize: 10,
        filters: [{ key: 'role', label: 'Role', options: Object.values(ROLES), get: (r) => r.roleLabel }, { key: 'status', label: 'Status', options: ['Active', 'Inactive'], get: (r) => r.status }],
        columns: [
            { key: 'id', label: 'Account', value: (r) => maskId(r.id), className: 'nowrap', render: (r) => h('span', { class: 'mono', text: maskId(r.id) }) },
            { key: 'name', label: 'Employee', value: (r) => r.name, render: (r) => personCell(r.name + (r.self ? ' (you)' : ''), maskId(r.employeeId), r.avatarUrl) },
            { key: 'email', label: 'E-mail', value: (r) => r.email, className: 'nowrap' },
            { key: 'department', label: 'Department', value: (r) => r.department },
            { key: 'role', label: 'Role', value: (r) => r.roleLabel, className: 'nowrap', render: (r) => badge(r.roleLabel) },
            { key: 'last', label: 'Last sign-in', value: (r) => r.lastLogin, className: 'nowrap', render: (r) => (r.lastLogin ? fmtDate(r.lastLogin) : '—'), csvValue: (r) => r.lastLogin },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => badge(r.status) },
            { key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap', render: (r) => rowActions([
                { label: 'View', title: 'View Account', desc: 'See this account’s details.', onClick: () => openView(r) },
                { label: 'Edit', title: 'Edit Account', desc: 'Change the e-mail or role of this account.', onClick: () => attempt(() => openEditUserForm(r), 'Account updated for ' + r.name + '.') },
                ...(r.self ? [] : [r.active
                    ? { label: 'Deactivate', danger: true, title: 'Deactivate Account', desc: 'Stop this account from signing in. Its history is kept.', onClick: async () => { if (!(await confirmDialog({ title: 'Deactivate ' + r.name + '?', message: 'They can no longer sign in. Their history is kept.', confirmLabel: 'Deactivate', tone: 'danger' }))) { return; } attempt(() => setUserActive(r.id, false).then(() => true), r.name + ' deactivated.'); } }
                    : { label: 'Activate', title: 'Activate Account', desc: 'Let this account sign in again.', onClick: () => attempt(() => setUserActive(r.id, true).then(() => true), r.name + ' activated.') }]),
            ], r.name) },
        ],
    });
    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openUserForm(), (id) => 'Account ' + id + ' created.') }, icon('plus', 16), 'Add account'));
    // The kpi strip and table frame are rendered by app/Views/pages/admin/users/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);

    // Open a deep-linked account (?view=<maskedId>) if present.
    const viewed = resolveRecord(rows, viewParam(), 'id');
    if (viewed) { openView(viewed); }
}
