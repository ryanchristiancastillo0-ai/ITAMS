import { h, nextId } from './dom.js';
import { openModal } from './modal.js';

/** Thrown by a form's onSubmit to show per-field messages: new FormError({ name: 'Already used' }, 'optional general message'). */
export class FormError extends Error {
    constructor(fields = {}, message = '') { super(message || 'Please correct the highlighted fields.'); this.fields = fields; }
}

/** Bootstrap Icon (bi-*) per field name. Overridable per field with def.icon (a name, or false to hide it). */
const FIELD_ICONS = {
    // People
    employeeId: 'person', recipientId: 'person', receivedBy: 'person', reportedBy: 'person',
    contactId: 'person', contactPerson: 'person', toEmployeeId: 'person', toContactId: 'person',
    techId: 'person', role: 'person-badge', holderType: 'people', toHolderType: 'people',
    // Organization
    departmentId: 'building', toDepartmentId: 'building', floorId: 'layers', parentId: 'diagram-3',
    locationId: 'geo-alt', toLocationId: 'geo-alt', position: 'briefcase',
    // Catalog and inventory
    assetId: 'box-seam', tag: 'upc', assignmentId: 'clipboard-check', categoryId: 'tags', category: 'tags',
    tracking: 'box-seam', productId: 'box-seam', supplierId: 'shop', vendorId: 'shop',
    brand: 'award', modelNumber: 'upc', unit: 'rulers', minStock: 'boxes', min: 'boxes', qty: '123',
    unitCost: 'cash-coin', estimate: 'cash-coin', finalCost: 'cash-coin',
    warrantyMonths: 'shield-check', warrantyAlertDays: 'bell', defaultLoanDays: 'calendar-range',
    // Dates
    hireDate: 'calendar-event', startDate: 'calendar-event', expectedDate: 'calendar-event', expectedReturn: 'calendar-event',
    preferredDate: 'calendar-event', lastDay: 'calendar-event', deliveryDate: 'calendar-event', newEnd: 'calendar-event',
    neededBy: 'calendar-event', observed: 'calendar-event',
    // Contact and free text
    email: 'envelope', phone: 'telephone', description: 'chat-left-text', fault: 'bug',
    notes: 'chat-left-text', note: 'chat-left-text', reason: 'chat-left-quote', justification: 'chat-left-quote',
    purpose: 'flag', reference: 'hash', certificateRef: 'patch-check', poRef: 'receipt', deliveryNo: 'receipt',
    // Choices and state
    type: 'sliders', status: 'activity', outcome: 'signpost-split', condition: 'stars', conditionAfter: 'stars',
    severity: 'exclamation-triangle', urgency: 'exclamation-circle', method: 'trash3', kind: 'shuffle',
};

/** Fallback icon by input type when the field name has no semantic entry. */
const TYPE_ICONS = {
    email: 'envelope', tel: 'telephone', date: 'calendar-event', number: '123',
    select: 'list-ul', textarea: 'chat-left-text', text: 'input-cursor-text',
};

/** The generic "name" field appears on several entities; pick its icon from the label. */
const NAME_LABEL_ICONS = [
    [/department/i, 'building'], [/location/i, 'geo-alt'], [/category/i, 'tags'], [/product/i, 'box-seam'],
    [/supplier/i, 'shop'], [/employee|full name/i, 'person'],
];

/** Bootstrap Icon name for a field definition (semantic name -> label wording -> input type). */
export function fieldIcon(def) {
    if (def.icon === false) { return ''; }
    if (typeof def.icon === 'string') { return def.icon; }
    if (def.name === 'name') {
        const label = String(def.label || '');
        const hit = NAME_LABEL_ICONS.find(([re]) => re.test(label));
        if (hit) { return hit[1]; }
    }
    return FIELD_ICONS[def.name] || TYPE_ICONS[def.type || 'text'] || 'input-cursor-text';
}

/** Modal header icon, chosen from the dialog title wording. */
const TITLE_ICONS = [
    [/contact details/i, 'telephone'],
    [/warranty/i, 'shield-check'],
    [/repair/i, 'wrench-adjustable'],
    [/incident/i, 'exclamation-triangle'],
    [/retirement/i, 'archive'],
    [/clearance/i, 'clipboard-check'],
    [/receive|inspect/i, 'clipboard-check'],
    [/^complete\b|close out/i, 'check2-circle'],
    [/transfer/i, 'arrow-left-right'],
    [/return/i, 'arrow-return-left'],
    [/loan/i, 'calendar-plus'],
    [/\bissuance\b/i, 'box-arrow-up'],
    [/assignment|\bassign\b/i, 'person-plus'],
    [/employee/i, 'person'],
    [/department/i, 'building'],
    [/location/i, 'geo-alt'],
    [/category/i, 'tags'],
    [/product|model/i, 'box-seam'],
    [/supplier/i, 'shop'],
    [/account|role/i, 'person-badge'],
    [/count/i, 'clipboard-check'],
    [/stock|minimum/i, 'boxes'],
    [/dispute/i, 'exclamation-octagon'],
    [/issue/i, 'exclamation-circle'],
    [/reject|cancel|resolve/i, 'chat-left-quote'],
];

/** Bootstrap Icon (bi-*) for a modal button label, so Save/Create/Delete read at a glance. */
export function buttonIcon(label) {
    const t = String(label || '');
    if (/^(cancel|close|back|no)/i.test(t)) { return 'x-lg'; }
    if (/delete|remove|discard/i.test(t)) { return 'trash3'; }
    if (/deactivate|disable|retire|reject|decline/i.test(t)) { return 'slash-circle'; }
    if (/^(add|create|new|register|record|log|submit|send|request|report|propose|start|begin)/i.test(t)) { return 'plus-lg'; }
    if (/approve|confirm|activate|enable|complete|receive|accept|issue|assign|transfer|resolve|save|update|apply|import/i.test(t)) { return 'check-lg'; }
    return 'check-lg';
}

export function modalIcon(title) {
    const t = String(title || '');
    const hit = TITLE_ICONS.find(([re]) => re.test(t));
    if (hit) { return hit[1]; }
    if (/^(add|new|create|start)\b/i.test(t)) { return 'plus-circle'; }
    if (/^(edit|update|change)\b/i.test(t)) { return 'pencil-square'; }
    return 'ui-checks';
}

/**
 * One labelled input with inline validation.
 * def: { name, label, type: text|number|email|select|textarea|checkbox, required, options, value, min, max, step, maxlength, help, placeholder, disabled, pattern, patternMessage, icon }
 */
export function field(def) {
    const id = nextId('f');
    const errId = id + '-err', helpId = id + '-help';
    const type = def.type || 'text';
    let input;
    if (type === 'select') {
        input = h('select', { class: 'form-select', id }, (def.options || []).map((o) => {
            const opt = typeof o === 'string' ? { value: o, label: o } : o;
            return h('option', { value: opt.value, text: opt.label });
        }));
    } else if (type === 'textarea') {
        input = h('textarea', { class: 'form-control', id, rows: def.rows || 3, maxlength: def.maxlength, placeholder: def.placeholder });
    } else if (type === 'checkbox') {
        input = h('input', { type: 'checkbox', class: 'form-check-input', id });
    } else {
        input = h('input', { type, class: 'form-control', id, min: def.min, max: def.max, step: def.step, maxlength: def.maxlength, placeholder: def.placeholder, autocomplete: 'off' });
    }
    if (def.disabled) { input.disabled = true; input.dataset.keepDisabled = '1'; }
    const set = (v) => { if (type === 'checkbox') { input.checked = Boolean(v); } else { input.value = v === null || v === undefined ? '' : v; } };
    const get = () => (type === 'checkbox' ? input.checked : type === 'number' ? (input.value === '' ? null : Number(input.value)) : input.value.trim());
    set(def.value);

    const err = h('div', { class: 'field__error', id: errId, role: 'alert', hidden: true });
    const help = def.help ? h('div', { class: 'field__help', id: helpId, text: def.help }) : null;
    // Checkbox labels stay plain; every other field gets a small muted Bootstrap Icon before the label text.
    const labelIcon = type === 'checkbox' ? '' : fieldIcon(def);
    const label = h('label', { class: 'field__label', for: id },
        labelIcon ? h('i', { class: 'bi bi-' + labelIcon + ' field__icon', 'aria-hidden': 'true' }) : null,
        def.label,
        def.required ? h('span', { class: 'field__req', 'aria-hidden': 'true', text: ' *' }) : null);
    const el = type === 'checkbox'
        ? h('div', { class: 'field field--check' }, input, label, help, err)
        : h('div', { class: 'field' }, label, input, help, err);
    input.setAttribute('aria-describedby', [help ? helpId : '', errId].filter(Boolean).join(' '));

    const api = {
        name: def.name, el, input, get, set,
        error(msg) { err.textContent = msg || ''; err.hidden = !msg; input.setAttribute('aria-invalid', msg ? 'true' : 'false'); el.classList.toggle('has-error', Boolean(msg)); },
        validate() {
            if (el.hidden) { api.error(''); return true; } // fields hidden by the form (e.g. not relevant to the chosen category) are skipped
            const v = get();
            let m = '';
            if (def.required && (v === null || v === '' || v === false)) { m = def.label + ' is required.'; }
            else if (type === 'number' && v !== null) {
                if (!Number.isFinite(v)) { m = def.label + ' must be a number.'; }
                else if (def.min !== undefined && v < def.min) { m = def.label + ' must be at least ' + def.min + '.'; }
                else if (def.max !== undefined && v > def.max) { m = def.label + ' must be at most ' + def.max + '.'; }
                else if (def.integer && !Number.isInteger(v)) { m = def.label + ' must be a whole number.'; }
            } else if (type === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { m = 'Enter a valid email address.'; }
            else if (def.pattern && v && !def.pattern.test(v)) { m = def.patternMessage || def.label + ' has an invalid format.'; }
            api.error(m);
            return !m;
        },
    };
    input.addEventListener('input', () => { if (!err.hidden) { api.validate(); } });
    return api;
}

/**
 * Modal form. onSubmit(values) may throw FormError (field messages) or any Error (general message).
 * Entered values are kept on failure; the buttons lock while saving so a double click cannot submit twice.
 * Resolves with onSubmit's return value, or null if cancelled.
 */
export function formModal({ title, fields, submitLabel = 'Save', onSubmit, size = 'md', intro, extra, icon }) {
    const built = fields.map(field);
    const banner = h('div', { class: 'form-banner', role: 'alert', hidden: true });
    const form = h('form', { class: 'form-stack', novalidate: true }, intro ? h('p', { class: 'text-muted mb-0', text: intro }) : null, banner, built.map((f) => f.el), extra || null);
    const labelled = (label, name) => [h('i', { class: 'bi bi-' + name, 'aria-hidden': 'true' }), label];
    const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-icon' }, ...labelled(submitLabel, buttonIcon(submitLabel)));
    const cancel = h('button', { type: 'button', class: 'btn btn-light btn-icon' }, ...labelled('Cancel', 'x-lg'));
    const m = openModal({ title, body: form, actions: [cancel, submit], size, icon: icon === false ? '' : (typeof icon === 'string' ? icon : modalIcon(title)) });
    submit.setAttribute('form', 'x'); // submit is wired below; footer sits outside the <form>
    cancel.addEventListener('click', () => m.close(null));

    async function run() {
        banner.hidden = true;
        const results = built.map((f) => f.validate());
        if (results.includes(false)) { built[results.indexOf(false)].input.focus(); return; }
        const values = Object.fromEntries(built.map((f) => [f.name, f.get()]));
        m.setBusy(true); submit.style.minWidth = submit.offsetWidth + 'px'; submit.replaceChildren(h('span', { class: 'btn-spinner', 'aria-hidden': 'true' }), 'Saving…');
        try {
            const out = await onSubmit(values);
            m.setBusy(false); m.close(out === undefined ? true : out);
        } catch (e) {
            m.setBusy(false); submit.replaceChildren(...labelled(submitLabel, buttonIcon(submitLabel))); submit.style.minWidth = '';
            if (e instanceof FormError) {
                Object.entries(e.fields).forEach(([name, msg]) => { const f = built.find((x) => x.name === name); if (f) { f.error(msg); } });
                banner.textContent = e.message; banner.hidden = false;
                const bad = built.find((x) => e.fields[x.name]); if (bad) { bad.input.focus(); }
            } else {
                console.error(e);
                banner.textContent = 'We couldn’t save your changes. Please try again.'; banner.hidden = false;
            }
        }
    }
    submit.removeAttribute('form');
    submit.addEventListener('click', run);
    form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
    return { modal: m, fields: built, result: m.closed };
}
