import { h } from '../../core/dom.js';
import { field, FormError } from '../../core/form.js';
import { toast } from '../../core/toast.js';
import { go } from '../../core/portal.js';
import { requestFormData, createRequest } from '../../services/requestService.js';
import { setHeaderActions } from '../../core/page.js';
import { maskedHref } from '../../core/idMask.js';

export async function mount(root) {
    const fd = await requestFormData();
    setHeaderActions();
    const defs = [
        { name: 'productId', label: 'What do you need?', type: 'select', required: true, options: [{ value: '', label: 'Select an item' }, ...fd.products.map((p) => ({ value: p.id, label: p.category + ' · ' + p.name }))] },
        { name: 'qty', label: 'Quantity', type: 'number', required: true, min: 1, value: 1, integer: true },
        { name: 'neededBy', label: 'Needed by', type: 'date', required: true, min: fd.today },
        { name: 'justification', label: 'Business reason', type: 'textarea', required: true, maxlength: 300, rows: 3, help: 'Why do you need this? (at least 10 characters)' },
        { name: 'notes', label: 'Additional notes', type: 'textarea', maxlength: 200, rows: 2 },
    ];
    const fields = defs.map(field);
    // The form frame (banner, buttons) is rendered by app/Views/pages/employee/my-requests/create.php; the fields depend on loaded data.
    const form = root.querySelector('form');
    const banner = form.querySelector('.form-banner');
    const submit = form.querySelector('[type="submit"]');
    form.querySelector('[data-slot="actions"]').before(...fields.map((f) => f.el));
    form.addEventListener('submit', async (e) => {
        e.preventDefault(); banner.hidden = true;
        const ok = fields.map((f) => f.validate());
        if (ok.includes(false)) { fields[ok.indexOf(false)].input.focus(); return; }
        submit.disabled = true;
        try {
            const id = await createRequest(Object.fromEntries(fields.map((f) => [f.name, f.get()])));
            toast('Request ' + id + ' submitted.');
            go(maskedHref('/employee/my-requests', id));
        } catch (err) {
            submit.disabled = false;
            if (err instanceof FormError) { Object.entries(err.fields).forEach(([n, m]) => { const f = fields.find((x) => x.name === n); if (f) { f.error(m); } }); }
            else { banner.textContent = err.message; banner.hidden = false; }
        }
    });
}
