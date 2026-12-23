import { h } from '../../../core/dom.js';

/** A list of "label — count" rows that link to the filtered records (the dashboard's attention list). items: [{ label, count, tone, href }] */
export function countList(items, { hideZero = false } = {}) {
    const rows = hideZero ? items.filter((i) => i.count > 0) : items;
    if (!rows.length) { return h('p', { class: 'panel-body page-note', text: 'Nothing needs attention.' }); }
    return h('ul', { class: 'attention' }, rows.map((i) => h('li', {}, h('a', { class: 'attention__row', href: i.href },
        h('span', { class: 'attention__dot dot--' + (i.count === 0 ? 'success' : i.tone), 'aria-hidden': 'true' }), h('span', { class: 'attention__label', text: i.label }), h('span', { class: 'attention__count', text: String(i.count) })))));
}
