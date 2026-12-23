import { h } from './dom.js';
import { icon } from './icons.js';

let host = null;

/** Brief confirmation (or error) message. Announced politely to assistive tech; dismissible. */
export function toast(message, tone = 'success') {
    if (!host) {
        host = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
        document.body.append(host);
    }
    const node = h('div', { class: 'toast-item toast-item--' + tone },
        icon(tone === 'danger' ? 'alert' : 'check', 16),
        h('span', { class: 'toast-item__text', text: message }),
        h('button', { type: 'button', class: 'toast-item__close', 'aria-label': 'Dismiss', onclick: () => remove() }, icon('x', 14)));
    let timer = null;
    function remove() { clearTimeout(timer); node.classList.remove('is-in'); setTimeout(() => node.remove(), 200); }
    host.append(node);
    requestAnimationFrame(() => node.classList.add('is-in'));
    timer = setTimeout(remove, tone === 'danger' ? 7000 : 4000);
}
