/*
 * Password & Security: change your password (the server checks the current one). Accounts that have no password, such as demo access,
 * get a short explanation instead of a form that could not work.
 */
import { h, nextId } from '../../../../core/dom.js';
import { FormError } from '../../../../core/form.js';
import { lazyRegion } from '../../../../core/loader.js';
import { sk } from '../../../../core/skeleton.js';
import { openModal } from '../../../../core/modal.js';
import { toast } from '../../../../core/toast.js';
import { api } from '../../../../services/api.js';
import { settingsRow, fieldBlock, formController, actionButtons } from './ui.js';

function codeInputs(onComplete) {
    const values = Array(6).fill('');
    const inputs = values.map((_, i) => h('input', {
        type: 'text', inputmode: 'numeric', autocomplete: i === 0 ? 'one-time-code' : 'off',
        maxlength: 1, class: 'form-control text-center fw-semibold', 'aria-label': `Code digit ${i + 1}`,
        style: 'width:3rem;height:3.25rem;padding:0;font-size:1.25rem;'
    }));
    const wrap = h('div', { class: 'd-flex gap-2 justify-content-center flex-wrap' }, inputs);
    const value = () => inputs.map((el) => el.value).join('');
    const focus = (i) => inputs[Math.max(0, Math.min(5, i))].focus();
    const fill = (text) => {
        const digits = String(text || '').replace(/\D/g, '').slice(0, 6).split('');
        inputs.forEach((el, i) => { el.value = digits[i] || ''; values[i] = el.value; });
        const next = Math.min(digits.length, 5);
        focus(next);
        if (digits.length === 6) { onComplete(value()); }
    };
    inputs.forEach((el, i) => {
        el.addEventListener('input', (e) => {
            const digits = String(el.value || '').replace(/\D/g, '');
            if (digits.length > 1) { fill(digits); return; }
            el.value = digits.slice(0, 1);
            if (el.value && i < 5) { focus(i + 1); }
            if (value().length === 6) { onComplete(value()); }
        });
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace' && !el.value && i > 0) { focus(i - 1); }
            if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); focus(i - 1); }
            if (e.key === 'ArrowRight' && i < 5) { e.preventDefault(); focus(i + 1); }
        });
        el.addEventListener('paste', (e) => {
            const text = (e.clipboardData || window.clipboardData)?.getData('text') || '';
            if (text) { e.preventDefault(); fill(text); }
        });
    });
    return { el: wrap, value, focus: () => focus(0), clear: () => { inputs.forEach((el) => { el.value = ''; }); focus(0); } };
}

async function openForgotPasswordModal(minLength = 8) {
    // Ask backend to send code to the signed-in user's email (no email input).
    let sent;
    try {
        sent = await api.post('/account/password/forgot-code', {});
    } catch (e) {
        toast(e.message || 'Could not send reset code.', 'danger');
        return;
    }

    const msg = h('p', { class: 'text-muted mb-3', text: `We sent a 6-digit code to ${sent.email}. Enter it below to reset your password.` });
    const err = h('div', { class: 'invalid-feedback d-block', style: 'min-height:1.25rem' });
    const submit = h('button', { type: 'button', class: 'btn btn-primary' }, 'Verify code');
    const resend = h('button', { type: 'button', class: 'btn btn-link px-0' }, 'Resend code');
    const cancel = h('button', { type: 'button', class: 'btn btn-light' }, 'Cancel');

    let submitting = false;
    let verifiedCode = '';
    let step = 'code';

    const code = codeInputs((v) => { if (!submitting && step === 'code') { void submitCode(v); } });

    const newPw = fieldBlock({ type: 'password', autocomplete: 'new-password', name: 'new' });
    const confirmPw = fieldBlock({ type: 'password', autocomplete: 'new-password', name: 'confirm' });
    const pwWrap = h('div', { class: 'd-grid gap-3', style: 'display:none' },
        settingsRow({ label: 'New password', forId: newPw.id, control: newPw.el }),
        settingsRow({ label: 'Confirm new password', forId: confirmPw.id, control: confirmPw.el })
    );

    const body = h('div', { class: 'd-grid gap-2' }, msg, code.el, err, pwWrap);
    const m = openModal({ title: 'Reset password', body, actions: [cancel, resend, submit], size: 'md', icon: 'shield-lock' });
    cancel.addEventListener('click', () => m.close(null));

    const setBusy = (b, label) => {
        submitting = b;
        submit.disabled = b; resend.disabled = b; cancel.disabled = b;
        submit.textContent = label || (step === 'code' ? 'Verify code' : 'Update password');
    };

    const showPwStep = (codeValue) => {
        step = 'password';
        verifiedCode = codeValue;
        code.el.style.display = 'none';
        resend.style.display = 'none';
        pwWrap.style.display = '';
        msg.textContent = 'Enter your new password.';
        err.textContent = '';
        submit.textContent = 'Update password';
        newPw.input.focus();
    };

    const submitCode = async (v) => {
        const codeValue = v || code.value();
        if (!/^\d{6}$/.test(codeValue)) { err.textContent = 'Enter the 6-digit code from your email.'; return; }
        err.textContent = '';
        setBusy(true, 'Verifying…');
        try {
            // Verify by attempting? No dedicated verify endpoint; move to password step and submit together.
            // We keep code and verify on final submit to stay atomic.
            showPwStep(codeValue);
        } finally {
            setBusy(false);
        }
    };

    const submitReset = async () => {
        const password = newPw.input.value;
        const confirm = confirmPw.input.value;
        err.textContent = '';
        newPw.error(''); confirmPw.error('');
        if (password.length < minLength) { newPw.error(`Use at least ${minLength} characters.`); return; }
        if (confirm !== password) { confirmPw.error('The two passwords don\'t match.'); return; }
        setBusy(true, 'Updating…');
        try {
            await api.post('/account/password/reset-code', { code: verifiedCode, password, password_confirmation: confirm });
            toast('Password updated.');
            m.close(true);
        } catch (e) {
            const fields = e.fields || {};
            if (fields.code) { step = 'code'; verifiedCode = ''; pwWrap.style.display = 'none'; code.el.style.display = ''; resend.style.display = ''; submit.textContent = 'Verify code'; msg.textContent = `We sent a 6-digit code to ${sent.email}. Enter it below to reset your password.`; err.textContent = fields.code; code.clear(); }
            else if (fields.password) { newPw.error(fields.password); }
            else if (fields.password_confirmation) { confirmPw.error(fields.password_confirmation); }
            else { err.textContent = e.message || 'Could not reset password.'; }
        } finally {
            setBusy(false);
        }
    };

    submit.addEventListener('click', () => {
        if (step === 'code') { void submitCode(); } else { void submitReset(); }
    });

    resend.addEventListener('click', async () => {
        err.textContent = '';
        resend.disabled = true; resend.textContent = 'Sending…';
        try {
            sent = await api.post('/account/password/forgot-code', {});
            msg.textContent = `We sent a new 6-digit code to ${sent.email}. Enter it below to reset your password.`;
            code.clear();
            toast('A new code was sent.');
        } catch (e) {
            err.textContent = e.message || 'Could not resend code.';
        } finally {
            resend.disabled = false; resend.textContent = 'Resend code';
        }
    });

    code.focus();
}

export function init({ body, actions }) {
    let ctrl = null;
    const region = lazyRegion(body, {
        load: ({ signal }) => api.get('/account/security', { signal }),
        skeleton: () => sk.form(3),
        render(info) {
            if (!info.canChangePassword) {
                actions.replaceChildren();
                return h('p', { class: 'settings-note', text: 'This account signs in without a password, so there is no password to change.' });
            }
            const formId = nextId('pw');
            const forgot = h('button', { type: 'button', class: 'btn btn-link px-0', text: 'Forgot password?' });
            forgot.addEventListener('click', () => { void openForgotPasswordModal(info.minLength); });
            const f = {
                current: fieldBlock({ type: 'password', autocomplete: 'current-password', name: 'current' }),
                new: fieldBlock({ type: 'password', autocomplete: 'new-password', name: 'new' }),
                confirm: fieldBlock({ type: 'password', autocomplete: 'new-password', name: 'confirm' }),
            };
            const form = h('form', { id: formId, class: 'settings-form', novalidate: true },
                settingsRow({ label: 'Current password', forId: f.current.id, control: h('div', { class: 'd-grid gap-1' }, f.current.el, h('div', {}, forgot)) }),
                settingsRow({ label: 'New password', help: 'Use at least ' + info.minLength + ' characters.', forId: f.new.id, control: f.new.el }),
                settingsRow({ label: 'Confirm new password', forId: f.confirm.id, control: f.confirm.el }));
            const btns = actionButtons(formId, 'Update Password');
            actions.replaceChildren(btns.el);
            ctrl = formController({
                form, fields: f, saveBtn: btns.save, cancelBtn: btns.cancel, saveLabel: 'Updating…', clearOnSave: true, trim: false, success: 'Password updated.',
                onSubmit: async (v) => {
                    const errs = {};
                    if (v.new.length < info.minLength) { errs.new = 'Use at least ' + info.minLength + ' characters.'; }
                    if (v.confirm !== v.new) { errs.confirm = 'The two passwords don\'t match.'; }
                    if (Object.keys(errs).length) { throw new FormError(errs); }
                    await api.put('/account/password', v);
                },
            });
            return form;
        },
    });
    return { load: () => region.run(), isDirty: () => Boolean(ctrl && ctrl.isDirty()) };
}
