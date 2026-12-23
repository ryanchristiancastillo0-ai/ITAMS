import { h } from '../../../core/dom.js';

/** Bootstrap Icons name (without "bi-") per queue kind. */
const KIND_ICONS = {
    Request: 'inbox', Prepare: 'box-seam', Return: 'arrow-return-left', Issue: 'exclamation-triangle',
    Inspect: 'search', Repair: 'wrench-adjustable', Overdue: 'clock-history',
};

const icon = (name) => h('i', { class: 'bi bi-' + name, 'aria-hidden': 'true' });

/** Actionable records that need IT staff attention, most urgent first. items: [{ tone, kind, text, href }] */
export function workQueue(items, total) {
    if (!items.length) { return h('p', { class: 'panel-body page-note', text: 'Nothing is waiting for you. Nice work.' }); }
    return h('div', {},
        h('ul', { class: 'queue' }, items.map((i) => h('li', {}, h('a', { class: 'queue__item', href: i.href },
            h('span', { class: 'queue__kind' }, icon(KIND_ICONS[i.kind] || 'list-task'), h('span', { text: i.kind })),
            h('span', { class: 'queue__text', text: i.text }),
            h('span', { class: 'queue__go row-link', title: 'Open' }, icon('arrow-right'), h('span', { class: 'queue__sr', text: 'Open' })))))),
        total > items.length ? h('p', { class: 'panel-body page-note', text: 'Showing the ' + items.length + ' most urgent of ' + total + ' tasks.' }) : null);
}
