import { h, nextId } from './dom.js';
import { icon } from './icons.js';

/**
 * Modal built on the native <dialog> (focus trap, Esc, inert background, top layer) with a short fade/scale.
 * Returns { el, body, foot, close(result), setBusy(bool), closed: Promise }.
 * While busy (a save in progress) Esc, the backdrop and the close button are ignored so work cannot be abandoned half-way.
 */
export function openModal({ title, body, actions = [], size = 'md', icon: iconName = '' }) {
    const titleId = nextId('modal-title');
    let busy = false, resolveClosed;
    const closed = new Promise((r) => { resolveClosed = r; });
    const closeBtn = h('button', { type: 'button', class: 'modal-sheet__close', 'aria-label': 'Close', onclick: () => api.close(null) }, icon('x', 16));
    const foot = h('div', { class: 'modal-sheet__foot' }, actions);
    const bodyEl = h('div', { class: 'modal-sheet__body' }, body);
    // Bootstrap Icon (font) shown in a soft tile before the title when one is provided.
    const headIcon = iconName ? h('span', { class: 'modal-sheet__icon', 'aria-hidden': 'true' }, h('i', { class: 'bi bi-' + iconName })) : null;
    const heading = h('div', { class: 'modal-sheet__heading' }, headIcon, h('h2', { class: 'modal-sheet__title', id: titleId, text: title }));
    const dlg = h('dialog', { class: 'modal-sheet modal-sheet--' + size, 'aria-labelledby': titleId },
        h('div', { class: 'modal-sheet__head' }, heading, closeBtn),
        bodyEl, actions.length ? foot : null);

    const api = {
        el: dlg, body: bodyEl, foot, closed,
        setBusy(b) { busy = b; dlg.querySelectorAll('button, input, select, textarea').forEach((n) => { n.disabled = b ? true : n.dataset.keepDisabled === '1'; }); dlg.classList.toggle('is-busy', b); },
        close(result) {
            if (busy) { return; }
            dlg.classList.remove('is-open');
            setTimeout(() => { if (dlg.open) { dlg.close(); } dlg.remove(); resolveClosed(result === undefined ? null : result); }, 160);
        },
    };
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); api.close(null); });
    dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) { api.close(null); } });
    document.body.append(dlg);
    dlg.showModal();
    requestAnimationFrame(() => dlg.classList.add('is-open'));
    const first = dlg.querySelector('[autofocus], input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled)');
    (first || closeBtn).focus();
    return api;
}

/** Yes/no confirmation for consequential actions. Resolves true only when the user confirms. */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary', icon }) {
    const bi = (name) => h('i', { class: 'bi bi-' + name, 'aria-hidden': 'true' });
    const ok = h('button', { type: 'button', class: 'btn btn-icon ' + (tone === 'danger' ? 'btn-danger' : 'btn-primary') }, bi(tone === 'danger' ? 'slash-circle' : 'check-lg'), confirmLabel);
    const cancel = h('button', { type: 'button', class: 'btn btn-light btn-icon' }, bi('x-lg'), cancelLabel);
    const headIcon = icon === false ? '' : (typeof icon === 'string' ? icon : (tone === 'danger' ? 'exclamation-triangle' : 'question-circle'));
    const m = openModal({ title, body: h('p', { class: 'modal-sheet__message', text: message }), actions: [cancel, ok], size: 'sm', icon: headIcon });
    ok.addEventListener('click', () => m.close(true));
    cancel.addEventListener('click', () => m.close(false));
    return m.closed.then((v) => v === true);
}
