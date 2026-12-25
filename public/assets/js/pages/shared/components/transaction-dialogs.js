/* Modal forms shared by the transaction list and detail pages. Each resolves with the service result, or null if cancelled. */
import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { formModal } from '../../../core/form.js';
import { plural } from '../../../core/ui.js';
import { createAssignment, assignmentFormData, extendLoan } from '../../../services/assignmentService.js';
import { createReturn, returnFormData, completeReturn, REASONS, CONDITIONS, OUTCOMES } from '../../../services/returnService.js';
import { createTransfer, transferFormData } from '../../../services/transferService.js';
import { createIssuance, issuanceFormData } from '../../../services/issuanceService.js';

const opts = (placeholder, list, label = (x) => x.name) => [{ value: '', label: placeholder }, ...list.map((x) => ({ value: x.id, label: label(x) }))];
const byName = (f) => Object.fromEntries(f.fields.map((x) => [x.name, x]));

/** Ask for a required written reason, then run `run(note)`. */
export function reasonDialog({ title, intro, label = 'Reason', confirmLabel = 'Confirm', run }) {
    return formModal({ title, intro, size: 'sm', submitLabel: confirmLabel, fields: [{ name: 'note', label, type: 'textarea', required: true, maxlength: 200, rows: 3 }], onSubmit: (v) => run(v.note) }).result;
}

export async function openAssignForm({ assetId = '', employeeId = '', productId = '' } = {}) {
    const fd = await assignmentFormData();
    if (productId) { fd.assets = fd.assets.filter((a) => a.productId === productId); }
    const f = formModal({
        title: 'New assignment', submitLabel: 'Assign asset', size: 'lg',
        intro: 'Only available equipment can be assigned. The asset becomes “Assigned” and is placed on the holder’s floor.',
        fields: [
            { name: 'assetId', label: 'Asset', type: 'select', required: true, value: assetId, options: opts('Select an available asset', fd.assets, (a) => a.label) },
            { name: 'holderType', label: 'Assign to', type: 'select', value: 'employee', options: [{ value: 'employee', label: 'An employee' }, { value: 'department', label: 'A shared department' }] },
            { name: 'employeeId', label: 'Employee', type: 'select', required: true, value: employeeId, options: opts('Select an employee', fd.employees) },
            { name: 'departmentId', label: 'Department', type: 'select', required: true, options: opts('Select a department', fd.departments) },
            { name: 'contactId', label: 'Contact person', type: 'select', required: true, options: opts('Select a contact', fd.employees), help: 'Who is accountable for shared equipment.' },
            { name: 'kind', label: 'Assignment type', type: 'select', value: 'permanent', options: [{ value: 'permanent', label: 'Permanent' }, { value: 'loan', label: 'Temporary loan' }] },
            { name: 'startDate', label: 'Start date', type: 'date', required: true, max: fd.today, value: fd.today },
            { name: 'expectedReturn', label: 'Expected return', type: 'date', required: true, min: fd.today },
            { name: 'notes', label: 'Notes', type: 'textarea', maxlength: 200, rows: 2 },
        ],
        onSubmit: (v) => createAssignment(v),
    });
    const x = byName(f);
    const sync = () => {
        const dept = x.holderType.get() === 'department';
        x.employeeId.el.hidden = dept; x.departmentId.el.hidden = !dept; x.contactId.el.hidden = !dept; x.expectedReturn.el.hidden = x.kind.get() !== 'loan';
    };
    ['holderType', 'kind'].forEach((n) => x[n].input.addEventListener('change', sync));
    x.notes.el.style.gridColumn = '1 / -1';
    sync();
    return f.result;
}

export async function openReturnForm({ assignmentId = '' } = {}) {
    const fd = await returnFormData();
    const locked = Boolean(assignmentId);
    const assignmentOptions = locked && !fd.assignments.some((a) => a.id === assignmentId)
        ? [{ value: assignmentId, label: assignmentId + ' (selected assignment)' }, ...opts('Select an assignment', fd.assignments, (a) => a.label).slice(1)]
        : opts('Select an assignment', fd.assignments, (a) => a.label);
    const f = formModal({
        title: 'Request a return', submitLabel: 'Request return', size: 'md',
        intro: 'Creates a pending return. The asset stays assigned until staff receive and inspect it.',
        fields: [
            { name: 'assignmentId', label: 'Assignment', type: 'select', required: true, value: assignmentId, options: assignmentOptions, disabled: locked, help: locked ? 'Selected from the current record. To change it, close and open from the correct assignment.' : '' },
            { name: 'reason', label: 'Reason', type: 'select', required: true, options: opts('Select a reason', REASONS.map((r) => ({ id: r, name: r }))) },
            { name: 'notes', label: 'Notes', type: 'textarea', maxlength: 200, rows: 2, help: 'Required when the reason is “Other”.' },
        ],
        onSubmit: (v) => createReturn(v),
    });
    byName(f).notes.el.style.gridColumn = '1 / -1';
    return f.result;
}

export async function openTransferForm({ type = '', assetId = '' } = {}) {
    const fd = await transferFormData();
    const assetLocked = Boolean(assetId);
    const f = formModal({
        title: 'New transfer', submitLabel: 'Request transfer', size: 'lg',
        intro: 'A transfer needs approval from an administrator before the equipment moves.',
        fields: [
            { name: 'type', label: 'Transfer type', type: 'select', required: true, value: type || 'Location', options: [{ value: 'Location', label: 'Move to another location' }, { value: 'Holder', label: 'Hand over to another holder' }], disabled: Boolean(type) },
            { name: 'assetId', label: 'Asset', type: 'select', required: true, options: [], disabled: assetLocked, help: assetLocked ? 'Selected from the current record. To change it, close and open from the correct asset.' : '' },
            { name: 'toLocationId', label: 'Destination', type: 'select', required: true, options: opts('Select a destination', fd.locations) },
            { name: 'toHolderType', label: 'New holder is', type: 'select', value: 'employee', options: [{ value: 'employee', label: 'An employee' }, { value: 'department', label: 'A shared department' }] },
            { name: 'toEmployeeId', label: 'New holder', type: 'select', required: true, options: opts('Select an employee', fd.employees) },
            { name: 'toDepartmentId', label: 'New department', type: 'select', required: true, options: opts('Select a department', fd.departments) },
            { name: 'toContactId', label: 'Contact person', type: 'select', required: true, options: opts('Select a contact', fd.employees) },
            { name: 'expectedDate', label: 'Expected date', type: 'date', min: fd.today },
            { name: 'reason', label: 'Reason', type: 'textarea', required: true, maxlength: 200, rows: 2 },
        ],
        onSubmit: (v) => createTransfer(v),
    });
    const x = byName(f);
    const fillAssets = () => {
        const list = x.type.get() === 'Holder' ? fd.held : fd.free;
        const keep = x.assetId.get();
        let options = opts('Select an asset', list, (a) => a.label);
        if (assetLocked && assetId && !list.some((a) => a.id === assetId)) {
            options = [{ value: assetId, label: assetId + ' (selected asset)' }, ...options.slice(1)];
        }
        x.assetId.input.replaceChildren(...options.map((o) => h('option', { value: o.value, text: o.label })));
        const preferred = assetLocked ? assetId : (list.some((a) => a.id === keep) ? keep : (list.some((a) => a.id === assetId) ? assetId : ''));
        x.assetId.set(preferred);
    };
    const sync = () => {
        const holder = x.type.get() === 'Holder', dept = x.toHolderType.get() === 'department';
        x.toLocationId.el.hidden = holder; x.toHolderType.el.hidden = !holder; x.toEmployeeId.el.hidden = !holder || dept; x.toDepartmentId.el.hidden = !holder || !dept; x.toContactId.el.hidden = !holder || !dept;
    };
    x.type.input.addEventListener('change', () => { fillAssets(); sync(); });
    x.toHolderType.input.addEventListener('change', sync);
    x.reason.el.style.gridColumn = '1 / -1';
    fillAssets(); sync();
    return f.result;
}

export async function openExtendLoan(row) {
    const fd = await assignmentFormData();
    return formModal({
        title: 'Extend loan', submitLabel: 'Extend loan', size: 'sm', intro: row.tag + ' · ' + row.holder + (row.expectedReturn ? ' · currently due ' + row.expectedReturn : ''),
        fields: [{ name: 'expectedReturn', label: 'New return date', type: 'date', required: true, min: fd.today }],
        onSubmit: (v) => extendLoan(row.id, v.expectedReturn),
    }).result;
}

/** Receive and inspect a returned item. `d` is the result of getReturn(). */
export function openCompleteReturn(d) {
    const f = formModal({
        title: 'Receive and inspect · ' + d.row.id, submitLabel: 'Complete return', size: 'md',
        intro: d.row.equipment + ' (' + d.row.tag + ') from ' + d.row.holder + '. Completing closes the assignment and updates the asset.',
        fields: [
            { name: 'condition', label: 'Condition on return', type: 'select', required: true, value: 'Good', options: CONDITIONS },
            { name: 'outcome', label: 'What happens to it?', type: 'select', required: true, value: 'Return to stock', options: Object.keys(OUTCOMES) },
            { name: 'locationId', label: 'Store at', type: 'select', required: true, options: opts('Select a location', d.locations) },
            { name: 'accessoriesComplete', label: 'Charger, cables and accessories returned', type: 'checkbox', value: true },
            { name: 'dataWiped', label: 'Data has been securely removed from this device', type: 'checkbox', value: false },
            { name: 'notes', label: 'Inspection notes', type: 'textarea', maxlength: 200, rows: 2, help: 'Required when sending for repair: describe the fault.' },
        ],
        onSubmit: (v) => completeReturn(d.row.id, v),
    });
    const x = byName(f);
    x.dataWiped.el.hidden = !d.dataBearing;
    x.notes.el.style.gridColumn = '1 / -1';
    return f.result;
}

/** New supply issuance with a small line editor. */
export async function openIssuanceForm({ departmentId = '', recipientId = '', productId = '', qty = 1, purpose = '', lines: presetLines = null, issueNow = true } = {}) {
    const fd = await issuanceFormData();
    const lines = presetLines ? presetLines.map((l) => ({ ...l })) : [{ productId, qty }];
    const rows = h('div', { class: 'line-editor' });
    const prod = (id) => fd.products.find((p) => p.id === id);
    function paint() {
        rows.replaceChildren(...lines.map((l) => {
            const hint = h('span', { class: 'line-editor__hint' });
            const sel = h('select', { class: 'form-select', 'aria-label': 'Supply item' }, opts('Select a supply', fd.products, (p) => p.name + ' (' + p.onHand + ' on hand)').map((o) => h('option', { value: o.value, text: o.label })));
            const qty = h('input', { type: 'number', class: 'form-control', min: 1, step: 1, value: l.qty, 'aria-label': 'Quantity' });
            const refresh = () => {
                const p = prod(l.productId);
                if (!p) { hint.textContent = ''; return; }
                const short = Number.isFinite(l.qty) && l.qty > p.onHand;
                hint.textContent = short ? 'Only ' + p.onHand + ' ' + plural(p.onHand, p.unit) + ' on hand' : p.onHand + ' ' + plural(p.onHand, p.unit) + ' on hand';
                hint.classList.toggle('is-short', short);
            };
            sel.value = l.productId;
            sel.addEventListener('change', () => { l.productId = sel.value; refresh(); });
            qty.addEventListener('input', () => { l.qty = qty.value === '' ? NaN : Number(qty.value); refresh(); });
            refresh();
            return h('div', { class: 'line-editor__row' }, h('div', { class: 'line-editor__main' }, sel, hint), qty,
                h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove item', disabled: lines.length === 1, onclick: () => { lines.splice(lines.indexOf(l), 1); paint(); } }, icon('x', 16)));
        }));
    }
    paint();
    const extra = h('div', { class: 'field', style: 'grid-column: 1 / -1' }, h('span', { class: 'field__label', text: 'Items' }), rows,
        h('button', { type: 'button', class: 'btn btn-light btn-sm line-editor__add', onclick: () => { lines.push({ productId: '', qty: 1 }); paint(); } }, icon('plus', 14), 'Add item'));
    const f = formModal({
        title: 'New supply issuance', submitLabel: 'Save issuance', size: 'lg',
        intro: 'Tick “Issue now” to take the stock immediately; otherwise it is saved as a pending request.',
        fields: [
            { name: 'departmentId', label: 'Department', type: 'select', required: true, value: departmentId, options: opts('Select a department', fd.departments) },
            { name: 'recipientId', label: 'Received by', type: 'select', required: true, value: recipientId, options: opts('Select a person', fd.employees) },
            { name: 'purpose', label: 'Purpose', required: true, maxlength: 80, value: purpose, placeholder: 'e.g. Monthly printing supplies' },
            { name: 'notes', label: 'Notes', maxlength: 120 },
            { name: 'issueNow', label: 'Issue now (deduct stock immediately)', type: 'checkbox', value: issueNow },
        ],
        extra,
        onSubmit: (v) => createIssuance({ ...v, lines: lines.map((l) => ({ ...l })) }),
    });
    const x = byName(f);
    x.departmentId.input.addEventListener('change', () => {
        const dep = x.departmentId.get(), people = dep ? fd.employees.filter((e) => e.departmentId === dep) : fd.employees;
        x.recipientId.input.replaceChildren(...opts('Select a person', people).map((o) => h('option', { value: o.value, text: o.label })));
        x.recipientId.set('');
    });
    return f.result;
}
