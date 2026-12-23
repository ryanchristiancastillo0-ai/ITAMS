import { h, nextId } from './dom.js';
import { icon } from './icons.js';

/**
 * Animated select built on Bootstrap's dropdown (keyboard support and positioning come from Bootstrap).
 * options: [{ value, label }]. The first option is typically the "All" choice.
 */
export function selectMenu({ label, options, value = '', onChange, align = 'start', className = '' }) {
    const id = nextId('sm');
    const valueEl = h('span', { class: 'select-menu__value' });
    const btn = h('button', {
        type: 'button', class: 'select-menu__btn', 'data-bs-toggle': 'dropdown', 'data-bs-auto-close': 'true',
        'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': label,
    }, h('span', { class: 'select-menu__label', text: label }), valueEl, icon('chevron-down', 14, 'select-menu__chev'));
    const list = h('ul', { class: 'dropdown-menu select-menu__list' + (align === 'end' ? ' dropdown-menu-end' : ''), role: 'listbox', id, 'aria-label': label });
    const root = h('div', { class: 'dropdown select-menu ' + className }, btn, list);
    let current = value;

    function paint() {
        const sel = options.find((o) => o.value === current) || options[0];
        valueEl.textContent = sel.label;
        root.classList.toggle('is-set', current !== (options[0] && options[0].value));
        list.querySelectorAll('.dropdown-item').forEach((b) => {
            const on = b.dataset.value === current;
            b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on));
        });
    }
    options.forEach((o) => {
        const item = h('button', { type: 'button', class: 'dropdown-item', role: 'option', 'data-value': o.value, 'aria-selected': 'false' },
            h('span', { class: 'select-menu__opt', text: o.label }), icon('check', 14, 'select-menu__check'));
        item.addEventListener('click', () => { current = o.value; paint(); if (onChange) { onChange(current); } });
        list.append(h('li', {}, item));
    });
    paint();
    return { el: root, get: () => current, set(v) { current = v; paint(); } };
}
