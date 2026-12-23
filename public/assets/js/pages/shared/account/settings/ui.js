/* Building blocks shared by the Settings sections: the label/control row, inline-validated fields and a dirty-aware form. */
import { h, nextId } from '../../../../core/dom.js';
import { FormError } from '../../../../core/form.js';
import { toast } from '../../../../core/toast.js';
import { withPending } from '../../../../core/pending.js';

/** One setting: label + optional helper on the left, the control on the right (stacks on narrow screens). */
export function settingsRow({ label, help, control, forId, role }) {
    const left = h('div', { class: 'srow__label' },
        forId ? h('label', { class: 'srow__name', for: forId, text: label }) : h('span', { class: 'srow__name', id: nextId('srow'), text: label }),
        help ? h('p', { class: 'srow__help', text: help }) : null);
    return h('div', { class: 'srow', role: role || null }, left, h('div', { class: 'srow__control' }, control));
}

/** An input with its own error line directly beneath it. */
export function fieldBlock({ type = 'text', value = '', readonly = false, maxlength, autocomplete = 'off', inputmode, placeholder, name }) {
    const id = nextId('sf');
    const input = h('input', { class: 'form-control', id, name, type, maxlength, autocomplete, inputmode, placeholder, readonly: readonly || null, 'aria-readonly': readonly ? 'true' : null });
    input.value = value;
    const error = h('div', { class: 'field__error', id: id + '-err', role: 'alert', hidden: true });
    input.setAttribute('aria-describedby', error.id);
    const setError = (msg) => {
        error.textContent = msg || ''; error.hidden = !msg;
        if (msg) { input.setAttribute('aria-invalid', 'true'); } else { input.removeAttribute('aria-invalid'); }
    };
    return { id, input, error, setError, el: h('div', { class: 'sfield' }, input, error) };
}

/**
 * Save/Cancel behaviour for a group of fieldBlocks.
 * Save is enabled only when something changed; Cancel restores the last saved values; submitting twice is impossible;
 * validation errors (FormError) appear beside the relevant fields and the entered values are kept.
 * onSubmit(values) resolves when saved. options.clearOnSave empties the fields after a save instead (password forms).
 */
export function formController({ form, fields, saveBtn, cancelBtn, saveLabel = 'Saving…', onSubmit, clearOnSave = false, trim = true, success = 'Changes saved.' }) {
    const editable = Object.entries(fields).filter(([, f]) => !f.input.readOnly);
    const initial = Object.fromEntries(editable.map(([k, f]) => [k, f.input.value]));
    let busy = false;
    const values = () => Object.fromEntries(editable.map(([k, f]) => [k, trim ? f.input.value.trim() : f.input.value]));
    const isDirty = () => editable.some(([k, f]) => f.input.value !== initial[k]);
    const sync = () => { const d = isDirty(); saveBtn.disabled = busy || !d; cancelBtn.disabled = busy || !d; };

    editable.forEach(([, f]) => f.input.addEventListener('input', () => { f.setError(''); sync(); }));
    cancelBtn.addEventListener('click', () => { editable.forEach(([k, f]) => { f.input.value = initial[k]; f.setError(''); }); sync(); });
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy || !isDirty()) { return; }
        busy = true; sync();
        try {
            await withPending(saveBtn, saveLabel, async () => {
                try {
                    await onSubmit(values());
                    editable.forEach(([k, f]) => { f.setError(''); if (clearOnSave) { f.input.value = ''; } initial[k] = f.input.value; });
                    toast(success);
                } catch (err) {
                    if (err instanceof FormError) {
                        editable.forEach(([k, f]) => f.setError(err.fields[k] || ''));
                        const first = editable.find(([k]) => err.fields[k]);
                        if (first) { first[1].input.focus(); } else { toast(err.message, 'danger'); }
                    } else { toast((err && err.message) || 'Could not save your changes.', 'danger'); }
                }
            });
        } finally { busy = false; sync(); }
    });
    sync();
    return { isDirty, sync, commit() { editable.forEach(([k, f]) => { initial[k] = f.input.value; }); sync(); } };
}

/** Save / Cancel pair for a section header, tied to a form by id so Enter in a field submits it. */
export function actionButtons(formId, saveText = 'Save Changes') {
    const cancel = h('button', { type: 'button', class: 'btn btn-light', disabled: true, text: 'Cancel' });
    const save = h('button', { type: 'submit', form: formId, class: 'btn btn-primary', disabled: true, text: saveText });
    return { cancel, save, el: h('div', { class: 'settings-actions' }, cancel, save) };
}
