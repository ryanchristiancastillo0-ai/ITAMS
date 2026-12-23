/* Small UI helpers shared by the transaction pages (kept identical in look to the inventory pages). */
import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { fmtDate, details as definitionList } from '../../../core/ui.js';
import { hydrateTabs } from '../../../core/tabs.js';
import { productImageForAsset, productImageForProduct } from '../../../core/productImage.js';
import { maskedHref } from '../../../core/idMask.js';

export const panel = (title, body, meta) => h('section', { class: 'panel' }, h('div', { class: 'panel__head' }, h('h2', { class: 'panel__title', text: title }), meta ? h('span', { class: 'panel__meta', text: meta }) : null), body);
export const cell = (label, ...kids) => h('td', { 'data-label': label }, ...kids);
export const table = (heads, rows, numFrom = 99) => h('div', { class: 'dt' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams dt-table' },
    h('thead', {}, h('tr', {}, heads.map((t, i) => h('th', { scope: 'col', class: i >= numFrom ? 'num' : '' }, t || h('span', { class: 'visually-hidden', text: 'Actions' }))))), h('tbody', {}, rows))));
export const stack = (main, sub) => h('span', { class: 'cell-stack' }, h('span', { class: 'strong', text: main }), sub ? h('span', { class: 'cell-stack__sub', text: sub }) : null);

/** Equipment identity cell: the asset's product-model thumbnail + equipment name + asset tag link. */
export const equipmentCell = (equipment, tag) => h('span', { class: 'product-cell' },
    productImageForAsset(tag, { size: 'md' }),
    h('span', { class: 'cell-stack' }, h('span', { class: 'strong', text: equipment }), h('a', { class: 'mono row-link', href: maskedHref('/inventory/assets', tag), text: tag })));
/** Equipment panel body for detail pages: the shared product image beside the existing specification list. */
export const equipmentDetail = (product, pairs, { size = 'xl', eager = false } = {}) => h('div', { class: 'product-detail' },
    productImageForProduct(product, { size, eager }),
    h('div', { class: 'product-detail__body' }, definitionList(pairs)));
export const link = (href, text, mono = true) => h('a', { class: (mono ? 'mono ' : '') + 'row-link', href, text });

/** One summary card (same markup as the dashboard KPIs). */
export function kpi({ label, value, sub, icon: name = 'box', tone }) {
    return h('div', { class: 'panel kpi' + (tone ? ' kpi--' + tone : '') },
        h('div', { class: 'kpi__top' }, h('span', { class: 'kpi__label', text: label }), icon(name, 16)),
        h('div', { class: 'kpi__value', text: String(value) }), h('div', { class: 'kpi__sub', text: sub }));
}
export const kpiRow = (cards) => h('section', { class: 'kpis', 'aria-label': 'Summary' }, cards.map(kpi));

export const when = (iso) => (iso ? new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }) : '—');

/** Events (oldest first, as stored) -> newest-first timeline items. */
export const toTimeline = (events) => events.slice().reverse().map((e) => ({ date: e.date, title: e.status + (e.ref ? ' · ' + e.ref : ''), detail: [e.by, e.note].filter(Boolean).join(' · ') }));

/** Point the page heading at the module list and show the record's name. Returns false (and renders a message) when the record is missing. */
export function headingFor({ parentHref, parentLabel, title, doc }) {
    const t = document.querySelector('.page-heading__title'), trail = document.querySelector('.page-heading__sub');
    if (trail) { trail.replaceChildren(h('a', { href: parentHref, class: 'crumb-link', text: parentLabel })); }
    if (t && title) { t.textContent = title; }
    if (doc) { document.title = doc + ' · ITAMS'; }
}

export const dateOrDash = (d) => (d ? fmtDate(d) : '—');

/** A button row placed under the content on detail pages (also mirrored in the page heading). */
export const detailGrid = (...panels) => h('div', { class: 'detail-grid' }, ...panels);

/** Two independently flowing columns: each stacks its own panels, so a tall panel never stretches or pushes its neighbour. DOM order = reading order on narrow screens (left column first). */
export const columns = (left, right) => h('div', { class: 'dash-grid' }, h('div', { class: 'dash-col' }, ...left.filter(Boolean)), h('div', { class: 'dash-col' }, ...right.filter(Boolean)));
/** Footer for a capped list: "Showing 5 of 23" plus a real link to the full list. */
export const moreLink = (shown, total, href, label = 'View all') => (total > shown
    ? h('div', { class: 'panel-more' }, h('span', { text: 'Showing ' + shown + ' of ' + total }), h('a', { class: 'row-link', href, text: label + ' (' + total + ')' }))
    : null);

const tabControllers = new WeakMap();
/**
 * Fill a detail page whose frame (summary strip + tabs) is rendered by PHP (components/detail-frame.php).
 * head: nodes for the summary strip; notices: callouts shown between it and the tabs; tabs: { tabId: node };
 * labels: { tabId: text } for tabs whose label carries a live count. Safe to call again after a change: it updates in place.
 */
export function fillDetail(root, { head, notices = [], tabs, labels = {} }) {
    root.querySelector('[data-slot="summary"]').replaceChildren(...head.filter(Boolean));
    const frame = root.querySelector('[data-slot="tabs"]');
    root.querySelectorAll('[data-notice]').forEach((n) => n.remove());
    notices.filter(Boolean).forEach((n) => { n.dataset.notice = ''; frame.before(n); });
    fillTabs(root, { tabs, labels });
}

/** Fill the summary cards rendered by components/cards/kpi-strip.php. values: { key: { value, sub, tone? } } */
export function fillKpis(root, values) {
    Object.entries(values).forEach(([key, v]) => {
        const card = root.querySelector('[data-kpi="' + key + '"]');
        card.querySelector('.kpi__value').textContent = String(v.value);
        card.querySelector('.kpi__sub').textContent = v.sub;
        card.classList.remove('kpi--warning', 'kpi--danger', 'kpi--success');
        if (v.tone) { card.classList.add('kpi--' + v.tone); }
    });
}

/** Put body inside the panel rendered by components/cards/panel.php (replacing any earlier body). Pass null to hide the panel. */
export function fillPanel(root, slot, body) {
    const section = root.querySelector('[data-slot="' + slot + '"]');
    [...section.children].slice(1).forEach((n) => n.remove());
    section.hidden = !body;
    if (body) { section.append(body); }
}

/**
 * Fill the tabs rendered by components/tabs.php (inside an element marked data-slot="tabs"). Wires them on first use.
 * tabs: { tabId: node }; labels: { tabId: text } for tabs whose label carries a live count.
 */
export function fillTabs(root, { tabs, labels = {}, active }) {
    const frame = root.querySelector('[data-slot="tabs"]');
    let t = tabControllers.get(frame);
    if (!t) { t = hydrateTabs(frame.querySelector('.tabs'), location.hash); tabControllers.set(frame, t); }
    Object.entries(tabs).forEach(([id, node]) => t.panel(id).replaceChildren(node));
    Object.entries(labels).forEach(([id, text]) => t.label(id, text));
    if (active) { t.select(active); }
}
