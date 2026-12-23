/* Modal forms for the organization pages. Each resolves with the service result, or null if cancelled. */
import { h } from '../../../core/dom.js';
import { formModal, FormError } from '../../../core/form.js';
import { saveEmployee, employeeFormData } from '../../../services/employeeService.js';
import { saveDepartment, departmentFormData, saveLocation, locationFormData, LOCATION_TYPES } from '../../../services/orgService.js';
import { createClearance, clearanceFormData, REASONS } from '../../../services/clearanceService.js';

const opts = (placeholder, list, label = (x) => x.name) => [{ value: '', label: placeholder }, ...list.map((x) => ({ value: x.id, label: label(x) }))];
const byName = (f) => Object.fromEntries(f.fields.map((x) => [x.name, x]));

const CUSTOM_POSITION = '__custom__';
const POSITION_GROUPS = [
    { match: ['information technology', ' it', 'it ', 'ict', 'tech', 'system', 'mis'], options: ['IT Manager', 'Systems Administrator', 'Network Administrator', 'IT Support Specialist', 'IT Technician', 'Help Desk Analyst', 'Security Analyst', 'Software Developer', 'Web Developer', 'QA Tester', 'Data Analyst', 'IT Intern / OJT'] },
    { match: ['human resource', 'hr', 'people'], options: ['HR Manager', 'HR Officer', 'HR Specialist', 'Recruiter', 'Training Coordinator', 'HR Assistant', 'Payroll Specialist', 'HR Intern / OJT'] },
    { match: ['finance', 'accounting', 'audit'], options: ['Finance Manager', 'Accountant', 'Accounting Staff', 'Bookkeeper', 'Payroll Officer', 'Auditor', 'Finance Assistant', 'Finance Intern / OJT'] },
    { match: ['admin'], options: ['Admin Manager', 'Administrative Officer', 'Admin Assistant', 'Office Clerk', 'Records Officer', 'Receptionist', 'Admin Intern / OJT'] },
    { match: ['operation'], options: ['Operations Manager', 'Operations Officer', 'Operations Supervisor', 'Coordinator', 'Operations Assistant', 'Operations Intern / OJT'] },
    { match: ['procurement', 'purchasing', 'supply', 'warehouse', 'inventory', 'logistics'], options: ['Procurement Manager', 'Procurement Officer', 'Purchasing Assistant', 'Inventory Officer', 'Warehouse Staff', 'Logistics Coordinator', 'Procurement Intern / OJT'] },
    { match: ['sales', 'marketing'], options: ['Sales Manager', 'Sales Officer', 'Marketing Officer', 'Marketing Specialist', 'Account Executive', 'Sales/Marketing Intern / OJT'] },
    { match: ['legal', 'compliance'], options: ['Legal Officer', 'Compliance Officer', 'Legal Assistant', 'Legal Intern / OJT'] },
    { match: ['engineering', 'maintenance'], options: ['Engineering Manager', 'Engineer', 'Maintenance Supervisor', 'Maintenance Technician', 'Engineering Intern / OJT'] },
];
const POSITION_FALLBACK = ['Manager', 'Supervisor', 'Officer', 'Specialist', 'Coordinator', 'Assistant', 'Clerk', 'Intern / OJT'];

function positionsForDepartment(departmentName) {
    const name = ` ${String(departmentName || '').toLowerCase()} `;
    const group = POSITION_GROUPS.find((g) => g.match.some((m) => name.includes(m)));
    return group ? group.options : POSITION_FALLBACK;
}
function positionOptions(departmentName) {
    return [
        { value: '', label: 'Select a position' },
        ...positionsForDepartment(departmentName).map((p) => ({ value: p, label: p })),
        { value: CUSTOM_POSITION, label: 'Custom position…' },
    ];
}

export async function openEmployeeForm(row = null) {
    const fd = await employeeFormData();
    const deps = fd.departments.slice();
    if (row && !deps.some((d) => d.id === row.departmentId)) { deps.push({ id: row.departmentId, name: row.department + ' (inactive)' }); }
    const depName = (id) => (deps.find((d) => d.id === id) || {}).name || '';
    const initialDep = row ? row.departmentId : '';
    const initialPos = row ? String(row.position || '').trim() : '';
    const initialList = positionsForDepartment(depName(initialDep));
    const initialIsCustom = !!initialPos && !initialList.includes(initialPos);

    const f = formModal({
        title: row ? 'Edit employee' : 'Add employee', submitLabel: row ? 'Save changes' : 'Add employee', size: 'md',
        fields: [
            { name: 'name', label: 'Full name', required: true, maxlength: 60, value: row && row.name },
            { name: 'email', label: 'Work e-mail', type: 'email', required: true, maxlength: 80, value: row && row.email },
            { name: 'departmentId', label: 'Department', type: 'select', required: true, value: initialDep, options: opts('Select a department', deps) },
            { name: 'position', label: 'Position', type: 'select', required: true, value: initialIsCustom ? CUSTOM_POSITION : (initialPos || ''), options: positionOptions(depName(initialDep)) },
            { name: 'positionCustom', label: 'Custom position', maxlength: 60, value: initialIsCustom ? initialPos : '', placeholder: 'Enter position title', help: 'Use this when the position is not in the list.' },
            { name: 'hireDate', label: 'Hire date', type: 'date', required: true, max: fd.today, value: row ? row.hireDate : fd.today },
            ...(!row ? [
                { name: 'password', label: 'Password', type: 'password', required: true, maxlength: 128, autocomplete: 'new-password', help: 'At least 8 characters, with 1 uppercase letter and 1 number.' },
                { name: 'passwordConfirmation', label: 'Confirm password', type: 'password', required: true, maxlength: 128, autocomplete: 'new-password' },
            ] : []),
        ],
        onSubmit: (v) => {
            const position = v.position === CUSTOM_POSITION ? String(v.positionCustom || '').trim() : String(v.position || '').trim();
            if (!position) { throw new FormError({ [v.position === CUSTOM_POSITION ? 'positionCustom' : 'position']: 'Select a position or enter a custom position.' }); }
            if (position.length > 60) { throw new FormError({ [v.position === CUSTOM_POSITION ? 'positionCustom' : 'position']: 'Position must be 60 characters or fewer.' }); }
            const payload = { name: v.name, email: v.email, departmentId: v.departmentId, position, hireDate: v.hireDate };
            if (!row) {
                const password = String(v.password || '');
                const confirm = String(v.passwordConfirmation || '');
                if (password.length < 8) { throw new FormError({ password: 'Password must be at least 8 characters long.' }); }
                if (!/[A-Z]/.test(password)) { throw new FormError({ password: 'Password must include at least 1 uppercase letter.' }); }
                if (!/\d/.test(password)) { throw new FormError({ password: 'Password must include at least 1 number.' }); }
                if (!confirm) { throw new FormError({ passwordConfirmation: 'Please confirm the password.' }); }
                if (password !== confirm) { throw new FormError({ passwordConfirmation: 'Passwords do not match.' }); }
                payload.password = password;
                payload.passwordConfirmation = confirm;
            }
            return saveEmployee(payload, row ? row.id : null);
        },
    });

    const x = byName(f);
    const syncPositions = () => {
        const dn = depName(x.departmentId.get());
        const list = positionsForDepartment(dn);
        const current = x.position.get();
        const keep = current && current !== CUSTOM_POSITION && list.includes(current) ? current : (current === CUSTOM_POSITION ? CUSTOM_POSITION : '');
        const select = x.position.input;
        select.replaceChildren(...positionOptions(dn).map((o) => {
            const opt = document.createElement('option');
            opt.value = o.value;
            opt.textContent = o.label;
            return opt;
        }));
        select.value = keep;
        syncCustom();
    };
    const syncCustom = () => { x.positionCustom.el.hidden = x.position.get() !== CUSTOM_POSITION; };
    x.departmentId.input.addEventListener('change', syncPositions);
    x.position.input.addEventListener('change', syncCustom);
    syncCustom();
    return f.result;
}

export async function openDepartmentForm(row = null) {
    const fd = await departmentFormData();
    return formModal({
        title: row ? 'Edit department' : 'Add department', submitLabel: row ? 'Save changes' : 'Add department', size: 'sm',
        fields: [
            { name: 'name', label: 'Department name', required: true, maxlength: 50, value: row && row.name },
            { name: 'floorId', label: 'Default floor', type: 'select', value: row ? row.floorId : '', options: opts('None', fd.floors), help: 'Equipment assigned to this department is placed here.' },
        ],
        onSubmit: (v) => saveDepartment(v, row ? row.id : null),
    }).result;
}

export async function openLocationForm(row = null) {
    const fd = await locationFormData();
    const f = formModal({
        title: row ? 'Edit location' : 'Add location', submitLabel: row ? 'Save changes' : 'Add location', size: 'sm',
        fields: [
            { name: 'name', label: 'Location name', required: true, maxlength: 60, value: row && row.name },
            { name: 'type', label: 'Type', type: 'select', required: true, value: row ? row.type : '', options: opts('Select a type', LOCATION_TYPES.map((t) => ({ id: t, name: t }))) },
            { name: 'parentId', label: 'Inside', type: 'select', required: true, value: row ? row.parentId || '' : '', options: opts('Select a site or floor', fd.parents.filter((p) => !row || p.id !== row.id), (p) => p.name + ' (' + p.type.toLowerCase() + ')') },
        ],
        onSubmit: (v) => saveLocation(v, row ? row.id : null),
    });
    const x = byName(f);
    const sync = () => { x.parentId.el.hidden = x.type.get() === 'Site'; };
    x.type.input.addEventListener('change', sync); sync();
    return f.result;
}

export async function openClearanceForm({ employeeId = '' } = {}) {
    const fd = await clearanceFormData();
    return formModal({
        title: 'Start IT clearance', submitLabel: 'Schedule clearance', size: 'md', intro: 'Creates the offboarding checklist. The employee is set to inactive when the clearance is completed.',
        fields: [
            { name: 'employeeId', label: 'Employee', type: 'select', required: true, value: employeeId, options: opts('Select an employee', fd.employees, (e) => e.name + (e.held ? ' · holds ' + e.held + ' item' + (e.held > 1 ? 's' : '') : '')) },
            { name: 'reason', label: 'Reason', type: 'select', required: true, options: opts('Select a reason', REASONS.map((r) => ({ id: r, name: r }))) },
            { name: 'lastDay', label: 'Last working day', type: 'date', required: true, value: fd.today },
        ],
        onSubmit: (v) => createClearance(v),
    }).result;
}
