/*
 * Contextual loading state for a button that starts an action: "Save Changes" -> "Saving…".
 * Disables the button while the action runs (so it cannot be submitted twice), keeps its width so the layout does not jump,
 * shows a compact inline spinner and restores everything afterwards, whether the action succeeded or failed.
 * It never repeats the action by itself.
 */
import { h } from './dom.js';

export async function withPending(button, label, action) {
    if (button.dataset.pending === '1') { return undefined; }
    const original = [...button.childNodes];
    button.dataset.pending = '1';
    button.style.minWidth = button.offsetWidth + 'px';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.replaceChildren(h('span', { class: 'btn-spinner', 'aria-hidden': 'true' }), label);
    try {
        return await action();
    } finally {
        button.replaceChildren(...original);
        button.style.minWidth = '';
        button.removeAttribute('aria-busy');
        delete button.dataset.pending;
        button.disabled = false; // callers that track state (e.g. Save only when changed) re-apply it right after
    }
}
