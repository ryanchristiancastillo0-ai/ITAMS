/* IT staff dashboard: today's operational work. Task-oriented, no organization-wide analytics. */
import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { badge, fmtDate } from '../../core/ui.js';
import { staffDashboard } from '../../services/dashboardService.js';
import { when, moreLink, fillKpis, fillPanel } from '../shared/components/ui-parts.js';
import { productImageFor, productImageForAsset } from '../../core/productImage.js';
import { openAssignForm, openIssuanceForm } from '../shared/components/transaction-dialogs.js';
import { openIncidentForm } from '../shared/components/maintenance-dialogs.js';
import { go } from '../../core/portal.js';
import { workQueue } from './components/work-queue.js';
import { maskedHref } from '../../core/idMask.js';

export async function mount(root) {
    const run = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(typeof msg === 'function' ? msg(out) : msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };
    async function render() {
        const d = await staffDashboard();
        const k = d.kpis;
        const a = d.alerts;
        const list = (rows, empty) => (rows.length ? h('ul', { class: 'alert-list' }, rows) : h('p', { class: 'page-note', text: empty }));
        const supplyRows = a.supplies.map((x) => h('li', {}, h('div', { class: 'alert-row' }, productImageFor(x.id, { size: 'md' }),
            h('span', { class: 'alert-row__main' }, h('a', { class: 'alert-row__name row-link', href: maskedHref('/inventory/supplies', x.id), text: x.name }), h('span', { class: 'alert-row__meta', text: x.qty + ' on hand · minimum ' + x.min })), badge(x.status))));
        const warrantyRows = a.warranties.map((w) => h('li', {}, h('div', { class: 'alert-row' }, productImageForAsset(w.tag, { size: 'md' }),
            h('span', { class: 'alert-row__main' }, h('a', { class: 'alert-row__id mono row-link', href: maskedHref('/inventory/assets', w.tag), text: w.tag }), h('span', { class: 'alert-row__name', text: w.name })),
            h('span', { class: 'alert-row__meta', text: 'Expires ' + fmtDate(w.end) + ' · ' + (w.left === 0 ? 'today' : w.left + (w.left === 1 ? ' day' : ' days') + ' left') }))));
        // The summary cards, quick actions and panel frames are rendered by app/Views/pages/it-staff/dashboard.php.
        fillKpis(root, {
            pendingRequests: { value: k.pendingRequests, sub: k.pendingRequests ? 'Waiting for a decision' : 'All requests handled', tone: k.pendingRequests ? 'warning' : '' },
            awaitingInspection: { value: k.awaitingInspection, sub: 'Equipment on hold' },
            activeRepairs: { value: k.activeRepairs, sub: 'In progress or waiting for parts' },
            pendingReturns: { value: k.pendingReturns, sub: 'To receive and inspect' },
        });
        fillPanel(root, 'queue', workQueue(d.queue, d.queueTotal));
        fillPanel(root, 'recent', d.recent.length
                    ? h('ul', { class: 'queue' }, d.recent.map((r) => h('li', { class: 'queue__item' }, h('span', { class: 'queue__kind', text: r.module }), h('span', { class: 'queue__text' }, h('strong', { text: r.action }), ' · ' + r.record), h('span', { class: 'panel__meta', text: when(r.at) }))))
                    : h('p', { class: 'page-note', text: 'Operations you and your team complete will appear here.' }));
        fillPanel(root, 'supplies', h('div', {}, list(supplyRows, 'No supplies are low or out of stock.'), moreLink(a.supplies.length, a.supplyTotal, '/inventory/supplies', 'View supplies')));
        fillPanel(root, 'warranties', h('div', {}, list(warrantyRows, 'No warranties end in the next ' + a.window + ' days.'), moreLink(a.warranties.length, a.warrantyTotal, '/maintenance/warranty', 'View warranty')));
        fillPanel(root, 'onhold', a.onHoldTotal ? h('p', { class: 'page-note' }, a.onHoldTotal + ' item' + (a.onHoldTotal === 1 ? ' is' : 's are') + ' waiting for inspection. ', h('a', { class: 'row-link', href: '/inventory/assets?q=On Hold', text: 'View assets' })) : null);
    }
    // Quick actions are rendered by PHP; wire them once. Each one that changes data refreshes the page.
    const act = (name) => root.querySelector('[data-action="' + name + '"]');
    act('receive').addEventListener('click', () => go('/inventory/receiving/new'));
    act('assign').addEventListener('click', () => run(() => openAssignForm(), (id) => 'Assignment ' + id + ' created.'));
    act('issue').addEventListener('click', () => run(() => openIssuanceForm(), (r) => 'Issuance ' + r.id + ' saved.'));
    act('return').addEventListener('click', () => go('/returns'));
    act('incident').addEventListener('click', () => run(() => openIncidentForm(), (id) => 'Incident ' + id + ' recorded.'));
    await render();
}
