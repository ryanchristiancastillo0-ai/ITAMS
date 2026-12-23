/* Employee dashboard: simple and personal. Only the signed-in person's own equipment, requests and tasks. */
import { h } from '../../core/dom.js';
import { badge, fmtDate } from '../../core/ui.js';
import { myDashboard } from '../../services/selfService.js';
import { fillKpis, fillPanel } from '../shared/components/ui-parts.js';
import { productImageFor } from '../../core/productImage.js';
import { maskedHref } from '../../core/idMask.js';

const list = (rows, empty) => (rows.length ? h('ul', { class: 'queue' }, rows) : h('p', { class: 'panel-body page-note', text: empty }));

export async function mount(root) {
    const d = await myDashboard(), c = d.counts;
    // The greeting, summary cards, quick actions and panel frames are rendered by app/Views/pages/employee/dashboard.php.
    const greeting = root.querySelector('[data-slot="greeting"]');
    greeting.querySelector('.panel__title').textContent = 'Hello, ' + d.name.split(' ')[0];
    greeting.querySelector('.page-note').textContent = d.department + ' · ' + d.id;
    fillKpis(root, {
        assigned: { value: c.assigned, sub: 'Currently with you' },
        pending: { value: c.pending, sub: 'Waiting for IT' },
        upcoming: { value: c.upcoming, sub: 'Returns in the next 14 days', tone: c.upcoming ? 'warning' : '' },
    });
    fillPanel(root, 'tasks', list(d.tasks.map((t) => h('li', {}, h('a', { class: 'queue__item', href: t.href }, h('span', { class: 'queue__text', text: t.text }), h('span', { class: 'queue__go row-link', text: 'Open' })))), 'Nothing needs your attention.'));
    fillPanel(root, 'requests', list(d.requests.map((r) => h('li', {}, h('a', { class: 'queue__item', href: maskedHref('/employee/my-requests', r.id) }, productImageFor(r.productId, { size: 'sm' }), h('span', { class: 'queue__kind', text: r.id }), h('span', { class: 'queue__text', text: r.qty + ' × ' + r.product }), badge(r.status)))), 'You have not made any requests yet.'));
    fillPanel(root, 'activity', list(d.activity.map((a) => h('li', {}, h('a', { class: 'queue__item', href: a.href }, h('span', { class: 'queue__text', text: a.text }), h('span', { class: 'panel__meta', text: fmtDate(a.date) })))), 'Your activity appears here.'));
}
