import { h } from '../../../core/dom.js';
import { formModal } from '../../../core/form.js';
import { openModal } from '../../../core/modal.js';
import { badge, details, fmtDate } from '../../../core/ui.js';
import { maskId } from '../../../core/idMask.js';
import { createUser, setUserRole, updateUser, userFormData, ROLES } from '../../../services/userService.js';

const opts = (placeholder, list) => [{ value: '', label: placeholder }, ...list.map((x) => ({ value: x.id, label: x.name }))];

function fillEmployeeOptions(select, employees, selectedId = '') {
    const current = selectedId || select.value;
    select.replaceChildren(...opts('Select an employee', employees).map((o) => {
        const opt = document.createElement('option');
        opt.value = o.value;
        opt.textContent = o.label;
        return opt;
    }));
    if (current && employees.some((e) => e.id === current)) {
        select.value = current;
    } else {
        select.value = '';
    }
}

export async function openUserForm() {
    const defaultRole = 'employee';
    const fd = await userFormData(defaultRole);
    if (!fd.employees.length) {
        const close = h('button', { type: 'button', class: 'btn btn-primary btn-icon' }, h('i', { class: 'bi bi-check-lg', 'aria-hidden': 'true' }), 'Close');
        const m = openModal({
            title: 'Add system account', size: 'sm', icon: 'person-plus',
            body: h('p', { class: 'text-muted mb-0', text: 'Every active employee already has a system account. Add a new employee first, then create their account here.' }),
            actions: [close],
        });
        close.addEventListener('click', () => m.close(null));
        return m.closed;
    }
    const m = formModal({
        title: 'Add system account', submitLabel: 'Create account', size: 'md',
        intro: 'Links an active employee to a role. The role decides which portal they enter. It is independent of their department.',
        fields: [
            { name: 'role', label: 'Role', type: 'select', required: true, value: defaultRole, options: opts('Select a role', fd.roles) },
            { name: 'employeeId', label: 'Employee', type: 'select', required: true, options: opts('Select an employee', fd.employees) },
            { name: 'password', label: 'Password', type: 'password', required: true, maxlength: 128, autocomplete: 'new-password', help: 'At least 8 characters, with 1 uppercase letter and 1 number.' },
            { name: 'passwordConfirmation', label: 'Confirm password', type: 'password', required: true, maxlength: 128, autocomplete: 'new-password' },
        ],
        onSubmit: (v) => {
            const password = String(v.password || '');
            const confirm = String(v.passwordConfirmation || '');
            if (password.length < 8) { throw new Error('Password must be at least 8 characters long.'); }
            if (!/[A-Z]/.test(password)) { throw new Error('Password must include at least 1 uppercase letter.'); }
            if (!/\d/.test(password)) { throw new Error('Password must include at least 1 number.'); }
            if (password !== confirm) { throw new Error('Passwords do not match.'); }
            return createUser({ employeeId: v.employeeId, role: v.role, password, passwordConfirmation: confirm });
        },
    });

    const roleField = m.fields.find((f) => f.name === 'role');
    const employeeField = m.fields.find((f) => f.name === 'employeeId');
    if (roleField && employeeField) {
        let request = 0;
        const syncEmployees = async () => {
            const seq = ++request;
            const role = String(roleField.get() || '');
            employeeField.input.disabled = true;
            try {
                const data = await userFormData(role);
                if (seq !== request) { return; }
                fillEmployeeOptions(employeeField.input, data.employees || []);
                employeeField.error('');
            } catch (e) {
                if (seq !== request) { return; }
                fillEmployeeOptions(employeeField.input, []);
                employeeField.error('Could not load employees for the selected role.');
            } finally {
                if (seq === request) { employeeField.input.disabled = false; }
            }
        };
        roleField.input.addEventListener('change', syncEmployees);
    }

    return m.result;
}

/** Read-only account summary. */
export function openUserDetails(row) {
    const close = h('button', { type: 'button', class: 'btn btn-light btn-icon' }, h('i', { class: 'bi bi-x-lg', 'aria-hidden': 'true' }), 'Close');
    const m = openModal({
        title: 'Account details', size: 'md', icon: 'person-badge', actions: [close],
        body: details([
            ['Account', maskId(row.id)], ['Employee', row.name + (row.self ? ' (you)' : '')], ['Employee ID', maskId(row.employeeId)],
            ['E-mail', row.email], ['Department', row.department], ['Role', badge(row.roleLabel)], ['Status', badge(row.status)],
            ['Last sign-in', row.lastLogin ? fmtDate(row.lastLogin) : 'Never'], ['Created', row.createdAt ? fmtDate(row.createdAt) : '—'],
        ]),
    });
    close.addEventListener('click', () => m.close(null));
    return m.closed;
}

/** Edit e-mail and role. Your own role is locked so you cannot lock yourself out. */
export function openEditUserForm(row) {
    return formModal({
        title: 'Edit account', submitLabel: 'Save changes', size: 'sm', intro: 'Account for ' + row.name + '. To stop someone signing in, use Deactivate instead.',
        fields: [
            { name: 'email', label: 'E-mail', type: 'email', required: true, value: row.email, maxlength: 150 },
            { name: 'role', label: 'Role', type: 'select', required: true, value: row.role, disabled: row.self, help: row.self ? 'You cannot change your own role.' : undefined,
                options: Object.entries(ROLES).map(([value, label]) => ({ value, label })) },
        ],
        onSubmit: (v) => updateUser(row.id, { email: v.email, role: row.self ? row.role : v.role }),
    }).result;
}

export function openRoleForm(row) {
    return formModal({
        title: 'Change role', submitLabel: 'Save role', size: 'sm', intro: row.name + ' currently has the role ' + row.roleLabel + '.',
        fields: [{ name: 'role', label: 'Role', type: 'select', required: true, value: row.role, options: Object.entries(ROLES).map(([value, label]) => ({ value, label })) }],
        onSubmit: (v) => setUserRole(row.id, v.role),
    }).result;
}
