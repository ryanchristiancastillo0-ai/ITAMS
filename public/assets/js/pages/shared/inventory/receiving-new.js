import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { field } from '../../../core/form.js';
import { toast } from '../../../core/toast.js';
import { details, fmtDate, fmtPeso, plural } from '../../../core/ui.js';
import { receivingFormData, validateStep, summarize, confirmReceipt, saveDraft, getDraft, REJECT_REASONS, CONDITIONS } from '../../../services/receivingService.js';
import { maskedHref } from '../../../core/idMask.js';

const STEPS = ['Delivery', 'Items', 'Inspection', 'Review', 'Confirm'];
const tagOf = (n) => 'AST-' + String(n).padStart(6, '0');

function numInput(value, onInput, attrs = {}) {
    const i = h('input', { type: 'number', class: 'form-control', value: Number.isFinite(value) ? value : '', ...attrs });
    i.addEventListener('input', () => onInput(i.value === '' ? NaN : Number(i.value)));
    return i;
}
const select = (options, value, onChange, label) => {
    const s = h('select', { class: 'form-select', 'aria-label': label }, options.map((o) => h('option', { value: o.value, text: o.label })));
    s.value = value; s.addEventListener('change', () => onChange(s.value));
    return s;
};
const td = (label, ...kids) => h('td', { 'data-label': label }, ...kids);

export async function mount(root, { ctx }) {
    const fd = await receivingFormData();
    const IT = fd.departments.find((d) => d.name === 'Information Technology') || fd.departments[0];
    let lineSeq = 0;
    const newLine = () => ({ key: 'L' + (++lineSeq), productId: '', ordered: 1, received: 1, unitCost: 0 });
    let data = {
        supplierId: '', poRef: '', deliveryNo: '', deliveryDate: fd.today, receivedBy: fd.employees.some((e) => e.id === ctx.user.id) ? ctx.user.id : '',
        locationId: '', notes: '', lines: [newLine()], inspection: {},
    };
    let step = 1, draftId = null, done = null, busy = false, fields1 = null;
    const title = document.querySelector('.page-heading__title');
    const trail = document.querySelector('.page-heading__sub');
    if (trail) { trail.replaceChildren(h('a', { href: '/inventory/receiving', class: 'crumb-link', text: 'Receiving' })); }

    const wanted = new URLSearchParams(location.search).get('draft');
    if (wanted) {
        const dr = await getDraft(wanted);
        if (dr) {
            data = structuredClone(dr.data); step = Math.min(dr.step, 4); draftId = dr.id;
            lineSeq = data.lines.reduce((m, l) => Math.max(m, parseInt(l.key.slice(1), 10) || 0), 0);
        } else { toast('That draft is no longer available. Starting a new receipt.', 'danger'); }
    }
    const prod = (id) => fd.products.find((p) => p.id === id);

    // The wizard frame (stepper, banner, content and footer areas) is rendered by app/Views/pages/shared/inventory/receiving/create.php.
    const stepper = root.querySelector('.stepper');
    const banner = root.querySelector('.form-banner');
    const content = root.querySelector('.wizard__content');
    const foot = root.querySelector('.wizard__foot');

    function problems(list) {
        banner.replaceChildren(h('strong', { text: list.length > 1 ? 'Please fix these before continuing:' : 'Please fix this before continuing:' }), h('ul', {}, list.map((m) => h('li', { text: m }))));
        banner.hidden = false; banner.scrollIntoView({ block: 'nearest' });
    }

    // ---------------- Step 1: delivery information ----------------
    function buildStep1() {
        fields1 = {
            supplierId: field({ name: 'supplierId', label: 'Supplier', type: 'select', required: true, value: data.supplierId, options: [{ value: '', label: 'Select a supplier' }, ...fd.suppliers.map((s) => ({ value: s.id, label: s.name }))] }),
            poRef: field({ name: 'poRef', label: 'Purchase order reference', required: true, maxlength: 30, value: data.poRef, placeholder: 'PO-2026-0123' }),
            deliveryNo: field({ name: 'deliveryNo', label: 'Delivery or invoice number', required: true, maxlength: 30, value: data.deliveryNo, placeholder: 'DR-40123' }),
            deliveryDate: field({ name: 'deliveryDate', label: 'Delivery date', type: 'date', required: true, max: fd.today, value: data.deliveryDate }),
            receivedBy: field({ name: 'receivedBy', label: 'Receiving staff', type: 'select', required: true, value: data.receivedBy, options: [{ value: '', label: 'Select a staff member' }, ...fd.employees.map((e) => ({ value: e.id, label: e.name }))] }),
            locationId: field({ name: 'locationId', label: 'Receiving location', type: 'select', required: true, value: data.locationId, options: [{ value: '', label: 'Select a location' }, ...fd.locations.map((l) => ({ value: l.id, label: l.name }))] }),
            notes: field({ name: 'notes', label: 'Notes', type: 'textarea', maxlength: 300, value: data.notes, rows: 2 }),
        };
        fields1.notes.el.style.gridColumn = '1 / -1';
        return h('div', {}, h('h2', { class: 'wizard__title', text: 'Delivery information' }), h('div', { class: 'form-stack' }, Object.values(fields1).map((f) => f.el)));
    }
    const collect1 = () => Object.entries(fields1).forEach(([k, f]) => { data[k] = f.get(); });

    // ---------------- Step 2: delivery items ----------------
    function buildStep2() {
        const total = h('strong');
        const tbody = h('tbody');
        const upd = () => { total.textContent = fmtPeso(data.lines.reduce((n, l) => n + (Number.isFinite(l.received) && Number.isFinite(l.unitCost) ? l.received * l.unitCost : 0), 0)); };
        function row(l) {
            const track = h('span'), sub = h('span');
            const refresh = () => { const p = prod(l.productId); track.textContent = p ? (p.tracking === 'individual' ? 'Individual' : 'Quantity · ' + p.unit) : '—'; sub.textContent = Number.isFinite(l.received) && Number.isFinite(l.unitCost) ? fmtPeso(l.received * l.unitCost) : '—'; upd(); };
            const cost = numInput(l.unitCost, (v) => { l.unitCost = v; refresh(); }, { min: 0, step: '0.01', 'aria-label': 'Unit cost' });
            const sel = select([{ value: '', label: 'Select a product' }, ...fd.products.map((p) => ({ value: p.id, label: p.name }))], l.productId, (v) => {
                l.productId = v; const p = prod(v); if (p && !l.unitCost) { l.unitCost = p.unitCost; cost.value = p.unitCost; } refresh();
            }, 'Product');
            const remove = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove item', onclick: () => { data.lines = data.lines.filter((x) => x !== l); delete data.inspection[l.key]; paint(); } }, icon('x', 16));
            refresh();
            return h('tr', {}, td('Product', sel), td('Tracking', track), td('Ordered', numInput(l.ordered, (v) => { l.ordered = v; }, { min: 1, step: 1, 'aria-label': 'Ordered quantity' })),
                td('Received', numInput(l.received, (v) => { l.received = v; refresh(); }, { min: 0, step: 1, 'aria-label': 'Received quantity' })), td('Unit cost (₱)', cost), td('Subtotal', sub), td('', remove));
        }
        function paint() { tbody.replaceChildren(...data.lines.map(row)); upd(); }
        paint();
        const add = h('button', { type: 'button', class: 'btn btn-light btn-sm', onclick: () => { data.lines.push(newLine()); paint(); } }, icon('plus', 14), 'Add item');
        return h('div', {}, h('h2', { class: 'wizard__title', text: 'Delivery items' }),
            h('div', { class: 'dt wizard__table' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams dt-table wizard-lines' },
                h('thead', {}, h('tr', {}, ['Product', 'Tracking', 'Ordered', 'Received', 'Unit cost (₱)', 'Subtotal', ''].map((t) => h('th', { scope: 'col', text: t })))), tbody))),
            h('div', { class: 'wizard__row' }, add, h('span', { class: 'wizard__total' }, 'Received value: ', total)));
    }

    // ---------------- Step 3: inspection ----------------
    function syncInspection() {
        const keep = {};
        data.lines.filter((l) => l.received > 0 && prod(l.productId)).forEach((l) => {
            const p = prod(l.productId), old = data.inspection[l.key];
            if (p.tracking === 'individual') {
                const units = (old && old.units) || [];
                while (units.length < l.received) { units.push({ serial: '', result: 'Accepted', reason: '', missingReason: '', condition: 'New', departmentId: IT.id }); }
                keep[l.key] = { units: units.slice(0, l.received) };
            } else {
                let rejected = old && Number.isInteger(old.rejected) ? Math.min(old.rejected, l.received) : 0;
                keep[l.key] = { accepted: l.received - rejected, rejected, reason: (old && old.reason) || '', locationId: (old && old.locationId) || data.locationId };
            }
        });
        data.inspection = keep;
    }

    function buildStep3() {
        syncInspection();
        const tagCells = [];
        const refreshTags = () => { let n = fd.nextAssetNo; tagCells.forEach(({ u, cell }) => { cell.textContent = u.result === 'Accepted' ? tagOf(n++) : '—'; }); };
        const sections = data.lines.filter((l) => data.inspection[l.key]).map((l) => {
            const p = prod(l.productId), ins = data.inspection[l.key];
            if (p.tracking === 'individual') {
                const rows = ins.units.map((u, i) => {
                    const tag = h('span', { class: 'mono' });
                    tagCells.push({ u, cell: tag });
                    const missing = h('input', { class: 'form-control', placeholder: 'Why is the serial missing?', 'aria-label': 'Missing serial reason', maxlength: 80, value: u.missingReason });
                    missing.addEventListener('input', () => { u.missingReason = missing.value; });
                    const reject = select([{ value: '', label: 'Rejection reason' }, ...REJECT_REASONS.map((r) => ({ value: r, label: r }))], u.reason, (v) => { u.reason = v; }, 'Rejection reason');
                    const cond = select(CONDITIONS.map((c) => ({ value: c, label: c })), u.condition, (v) => { u.condition = v; }, 'Condition');
                    const dep = select(fd.departments.map((d) => ({ value: d.id, label: d.name })), u.departmentId, (v) => { u.departmentId = v; }, 'Owning department');
                    const serial = h('input', { class: 'form-control mono-input', 'aria-label': 'Serial number', maxlength: 40, value: u.serial, placeholder: 'Serial number' });
                    const sync = () => {
                        const acc = u.result === 'Accepted';
                        missing.hidden = !(acc && !u.serial.replace(/[\s\-_.]/g, ''));
                        reject.hidden = acc; cond.disabled = !acc; dep.disabled = !acc; refreshTags();
                    };
                    serial.addEventListener('input', () => { u.serial = serial.value; sync(); });
                    const result = select([{ value: 'Accepted', label: 'Accepted' }, { value: 'Rejected', label: 'Rejected' }], u.result, (v) => { u.result = v; sync(); }, 'Inspection result');
                    const tr = h('tr', {}, td('Unit', String(i + 1)), td('Serial number', serial), td('Result', result), td('Notes', missing, reject), td('Condition', cond), td('Owning department', dep), td('Asset tag', tag));
                    sync();
                    return tr;
                });
                return h('div', { class: 'wizard__line' }, h('h3', { class: 'wizard__sub', text: p.name + ' · ' + l.received + ' ' + plural(l.received, 'unit') + ' received' }),
                    h('div', { class: 'dt wizard__table' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams dt-table wizard-units' },
                        h('thead', {}, h('tr', {}, ['Unit', 'Serial number', 'Result', 'Notes', 'Condition', 'Owning department', 'Asset tag'].map((t) => h('th', { scope: 'col', text: t })))), h('tbody', {}, rows)))));
            }
            const reasonSel = select([{ value: '', label: 'Rejection reason' }, ...REJECT_REASONS.map((r) => ({ value: r, label: r }))], ins.reason, (v) => { ins.reason = v; }, 'Rejection reason');
            const acc = numInput(ins.accepted, () => {}, { min: 0, max: l.received, step: 1, 'aria-label': 'Accepted quantity' });
            const rej = numInput(ins.rejected, () => {}, { min: 0, max: l.received, step: 1, 'aria-label': 'Rejected quantity' });
            const sync = () => { reasonSel.hidden = !(ins.rejected > 0); };
            acc.addEventListener('input', () => { ins.accepted = acc.value === '' ? NaN : Number(acc.value); ins.rejected = Number.isFinite(ins.accepted) ? l.received - ins.accepted : NaN; rej.value = Number.isFinite(ins.rejected) ? ins.rejected : ''; sync(); });
            rej.addEventListener('input', () => { ins.rejected = rej.value === '' ? NaN : Number(rej.value); ins.accepted = Number.isFinite(ins.rejected) ? l.received - ins.rejected : NaN; acc.value = Number.isFinite(ins.accepted) ? ins.accepted : ''; sync(); });
            const loc = select([{ value: '', label: 'Select a location' }, ...fd.locations.map((x) => ({ value: x.id, label: x.name }))], ins.locationId, (v) => { ins.locationId = v; }, 'Storage location');
            sync();
            return h('div', { class: 'wizard__line' }, h('h3', { class: 'wizard__sub', text: p.name + ' · ' + l.received + ' ' + plural(l.received, p.unit) + ' received' }),
                h('div', { class: 'dt wizard__table' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams dt-table' },
                    h('thead', {}, h('tr', {}, ['Accepted', 'Rejected', 'Rejection reason', 'Storage location'].map((t) => h('th', { scope: 'col', text: t })))),
                    h('tbody', {}, h('tr', {}, td('Accepted', acc), td('Rejected', rej), td('Rejection reason', reasonSel), td('Storage location', loc)))))));
        });
        refreshTags();
        return h('div', {}, h('h2', { class: 'wizard__title', text: 'Inspection' }),
            h('p', { class: 'page-note', text: 'Check each received unit. Accepted units are registered as assets; rejected units stay on the receipt only.' }), sections);
    }

    // ---------------- Step 4 and 5: review and confirm ----------------
    function buildStep4() {
        const sum = summarize(data);
        const sup = fd.suppliers.find((s) => s.id === data.supplierId), loc = fd.locations.find((l) => l.id === data.locationId), who = fd.employees.find((e) => e.id === data.receivedBy);
        const follow = sum.lines.filter((l) => l.product && (l.rejected > 0 || l.missing > 0)).map((l) => l.product.name + ': ' + [l.rejected ? l.rejected + ' rejected' : '', l.missing ? l.missing + ' not delivered' : ''].filter(Boolean).join(', '));
        const rows = sum.lines.filter((l) => l.product).map((l) => h('tr', {}, td('Product', h('span', { class: 'strong', text: l.product.name })), td('Ordered', String(l.ordered)), td('Received', String(l.received)),
            td('Accepted', h('strong', { text: String(l.accepted) })), td('Rejected', String(l.rejected)), td('Missing', String(l.missing)), td('Accepted value', fmtPeso(l.value))));
        return h('div', {}, h('h2', { class: 'wizard__title', text: 'Review' }),
            h('div', { class: 'detail-grid' },
                h('section', { class: 'panel' }, h('div', { class: 'panel__head' }, h('h3', { class: 'panel__title', text: 'Delivery' })), details([
                    ['Supplier', sup && sup.name], ['Purchase order', data.poRef], ['Delivery / invoice', data.deliveryNo], ['Delivery date', fmtDate(data.deliveryDate)], ['Received by', who && who.name], ['Location', loc && loc.name]])),
                h('section', { class: 'panel' }, h('div', { class: 'panel__head' }, h('h3', { class: 'panel__title', text: 'Totals' })), details([
                    ['Ordered', String(sum.ordered)], ['Received', String(sum.received)], ['Accepted', h('strong', { text: String(sum.accepted) })], ['Rejected', String(sum.rejected)], ['Missing', String(sum.missing)], ['Accepted inventory value', h('strong', { text: fmtPeso(sum.value) })]]))),
            h('div', { class: 'dt wizard__table' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams dt-table' },
                h('thead', {}, h('tr', {}, ['Product', 'Ordered', 'Received', 'Accepted', 'Rejected', 'Missing', 'Accepted value'].map((t, i) => h('th', { scope: 'col', class: i ? 'num' : '', text: t })))), h('tbody', {}, rows)))),
            follow.length ? h('div', { class: 'callout' }, icon('alert', 16), h('div', {}, h('strong', { text: 'Supplier follow-up' }), h('ul', {}, follow.map((f) => h('li', { text: f }))))) : h('p', { class: 'page-note', text: 'No rejected or missing items. Nothing to follow up with the supplier.' }));
    }
    function buildStep5() {
        const sum = summarize(data);
        const effects = [];
        let n = fd.nextAssetNo;
        data.lines.filter((l) => data.inspection[l.key] && prod(l.productId)).forEach((l) => {
            const p = prod(l.productId), ins = data.inspection[l.key];
            if (p.tracking === 'individual') {
                const a = ins.units.filter((u) => u.result === 'Accepted').length;
                if (a) { effects.push(a + ' asset record' + (a > 1 ? 's' : '') + ' created for ' + p.name + ' (' + tagOf(n) + (a > 1 ? ' to ' + tagOf(n + a - 1) : '') + ').'); n += a; }
            } else if (ins.accepted > 0) { effects.push('Stock of ' + p.name + ' increases by ' + ins.accepted + ' ' + plural(ins.accepted, p.unit) + '.'); }
        });
        if (sum.rejected) { effects.push(sum.rejected + ' rejected unit' + (sum.rejected > 1 ? 's' : '') + ' stay on the receipt and are not added to inventory.'); }
        if (sum.missing) { effects.push(sum.missing + ' undelivered unit' + (sum.missing > 1 ? 's are' : ' is') + ' recorded as missing.'); }
        effects.push('A receipt, stock movements and an audit entry are recorded.');
        return h('div', {}, h('h2', { class: 'wizard__title', text: 'Confirm receiving' }), h('p', { class: 'page-note', text: 'Confirming applies all of the following together. This cannot be edited afterwards.' }),
            h('ul', { class: 'effects' }, effects.map((x) => h('li', {}, icon('check', 16), x))));
    }
    function buildDone() {
        return h('div', { class: 'wizard__done' }, h('span', { class: 'empty-state__icon wizard__ok' }, icon('check', 22)),
            h('h2', { class: 'wizard__title', text: 'Receiving confirmed' }), h('p', { class: 'page-note', text: done.id + ' was recorded: ' + done.accepted + ' accepted, ' + done.rejected + ' rejected, ' + done.missing + ' missing.' }),
            h('div', { class: 'wizard__row wizard__row--center' }, h('a', { class: 'btn btn-primary', href: maskedHref('/inventory/receiving', done.id), text: 'View receipt' }), h('a', { class: 'btn btn-light', href: '/inventory/receiving/new', text: 'Receive another delivery' }), h('a', { class: 'btn btn-light', href: '/inventory/receiving', text: 'Back to Receiving' })));
    }

    // ---------------- Navigation ----------------
    async function next() {
        banner.hidden = true;
        if (step === 1) {
            collect1();
            const ok = Object.values(fields1).map((f) => f.validate());
            if (ok.includes(false)) { Object.values(fields1)[ok.indexOf(false)].input.focus(); return; }
        }
        for (let s = 1; s <= Math.min(step, 3); s++) {
            const errs = validateStep(s, data);
            if (errs.length) { if (s !== step) { step = s; render(); } problems(errs); return; }
        }
        step += 1; render(); window.scrollTo({ top: 0 });
    }
    function back() { if (step === 1) { return; } step -= 1; render(); window.scrollTo({ top: 0 }); }
    async function save() {
        if (step === 1 && fields1) { collect1(); }
        try { draftId = await saveDraft(data, step, draftId, ctx.user.name); toast('Draft saved. You can continue it from the Receiving page.'); } catch (e) { toast('The draft could not be saved.', 'danger'); }
    }
    async function confirm(btn) {
        if (busy) { return; }
        busy = true; btn.disabled = true; btn.textContent = 'Confirming…'; banner.hidden = true;
        const sum = summarize(data);
        try {
            const id = await confirmReceipt(data, draftId);
            done = { id, accepted: sum.accepted, rejected: sum.rejected, missing: sum.missing };
            toast('Receiving confirmed: ' + id + '.'); render();
        } catch (e) {
            busy = false; btn.disabled = false; btn.textContent = 'Confirm receiving';
            if (e.problems) { step = Math.min(e.step || step, 4); render(); problems(e.problems); } else { console.error(e); problems(['We could not save this receipt. Nothing was changed.']); }
        }
    }

    function render() {
        [...stepper.children].forEach((li, i) => {
            const passed = done || i + 1 < step;
            li.className = 'stepper__step' + (passed ? ' is-done' : i + 1 === step ? ' is-current' : '');
            if (!done && i + 1 === step) { li.setAttribute('aria-current', 'step'); } else { li.removeAttribute('aria-current'); }
            li.querySelector('.stepper__dot').replaceChildren(passed ? icon('check', 12) : String(i + 1));
        });
        if (done) { content.replaceChildren(buildDone()); foot.replaceChildren(); banner.hidden = true; return; }
        content.replaceChildren([buildStep1, buildStep2, buildStep3, buildStep4, buildStep5][step - 1]());
        const primary = step === 5
            ? h('button', { type: 'button', class: 'btn btn-primary', text: 'Confirm receiving' })
            : h('button', { type: 'button', class: 'btn btn-primary', onclick: next, text: step === 4 ? 'Continue to confirm' : 'Continue' });
        if (step === 5) { primary.addEventListener('click', () => confirm(primary)); }
        foot.replaceChildren(h('a', { class: 'btn btn-link', href: '/inventory/receiving', text: 'Cancel' }),
            h('div', { class: 'wizard__actions' }, step > 1 ? h('button', { type: 'button', class: 'btn btn-light', onclick: back, text: 'Back' }) : null,
                step < 5 ? h('button', { type: 'button', class: 'btn btn-light', onclick: save, text: 'Save draft' }) : null, primary));
        if (title) { title.textContent = 'New receiving'; }
    }
    render();
}
