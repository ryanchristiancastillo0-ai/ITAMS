import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate, fmtPeso, plural } from '../../../core/ui.js';
import { setHeaderActions } from '../../../core/page.js';
import { getIssuance, issuePending, cancelIssuance } from '../../../services/issuanceService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { panel, table, cell, headingFor, toTimeline, link, detailGrid, fillDetail } from '../components/ui-parts.js';
import { productCell } from '../../../core/productImage.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

export async function mount(root, { args }) {
    async function render() {
        const d = await getIssuance(args.id);
        headingFor({ parentHref: '/issuance', parentLabel: 'Supply Issuance', title: d ? d.row.id : 'Issuance not found', doc: d ? d.row.id : 'Issuance not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No issuance ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/issuance', text: 'Back to Supply Issuance' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, i = d.issuance;
        const short = d.lines.filter((l) => !l.enough);
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };

        setHeaderActions(...(r.open ? [
            h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => reasonDialog({ title: 'Cancel ' + r.id + '?', intro: 'The request is closed and no stock is taken.', confirmLabel: 'Cancel request', run: (note) => cancelIssuance(r.id, note) }), r.id + ' cancelled.') }, 'Cancel request'),
            h('button', { type: 'button', class: 'btn btn-primary', disabled: short.length > 0, title: short.length ? 'Not enough stock: ' + short.map((l) => l.product.name).join(', ') : null, onclick: async () => {
                if (!(await confirmDialog({ title: 'Issue ' + r.id + '?', message: r.units + ' unit' + (r.units === 1 ? '' : 's') + ' will be taken from stock for ' + r.department + '.', confirmLabel: 'Issue supplies' }))) { return; }
                again(() => issuePending(r.id).then(() => true), r.id + ' issued. Stock updated.');
            } }, icon('check', 16), 'Issue supplies'),
        ] : [h('button', { type: 'button', class: 'btn btn-light', onclick: () => window.print() }, icon('printer', 16), 'Print slip')]));

        const overview = detailGrid(
            panel('Request', details([
                ['Reference', h('span', { class: 'mono', text: r.id })], ['Department', r.department], ['Received by', r.recipient], ['Requested by', d.requestedBy], ['Requested on', fmtDate(i.requestedAt)],
                ['Purpose', i.purpose], ['Notes', i.notes],
            ])),
            panel('Fulfilment', details([
                ['Status', badge(r.status)], ['Issued on', i.issuedAt ? fmtDate(i.issuedAt) : null], ['Issued by', r.issuedBy || null], ['Items', String(r.items)], ['Total quantity', String(r.units)], ['Total value', h('strong', { text: fmtPeso(r.value) })],
            ])));

        const items = table(['Supply', 'Requested', 'On hand now', 'Availability', 'Taken from'], d.lines.map((l) => h('tr', {},
            cell('Supply', productCell(l.product.name, l.product.brand, { productId: l.product.id, href: maskedHref('/inventory/supplies', l.product.id) })),
            cell('Requested', l.qty + ' ' + plural(l.qty, l.product.unit)), cell('On hand now', l.onHand + ' ' + plural(l.onHand, l.product.unit)),
            cell('Availability', r.open ? badge(l.enough ? 'In Stock' : 'Out of Stock', l.enough ? 'success' : 'danger') : '—'),
            cell('Taken from', l.allocations.length ? h('span', { class: 'cell-stack' }, l.allocations.map((a) => h('span', { class: 'cell-stack__sub', text: a.location + ' · ' + a.qty + ' (' + a.movementId + ')' }))) : '—'))));

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(r.status),
                h('span', { class: 'asset-head__meta', text: r.department + ' · ' + r.summary + ' · ' + r.units + ' unit' + (r.units === 1 ? '' : 's') }),
            ],
            notices: [
                short.length && r.open ? h('div', { class: 'callout' }, icon('alert', 16), h('div', {}, h('strong', { text: 'Not enough stock to issue this request.' }),
                        h('ul', {}, short.map((l) => h('li', { text: l.product.name + ': ' + l.qty + ' requested, ' + l.onHand + ' on hand' }))), h('a', { class: 'row-action', href: '/inventory/receiving/new', text: 'Receive a delivery' }))) : null,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                items: items,
                activity: timeline(toTimeline(i.events)),
            },
            labels: {
                items: 'Items (' + r.items + ')',
            },
        });
    }
    await render();
}
