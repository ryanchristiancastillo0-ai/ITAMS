import { h } from '../../../core/dom.js';
import { tabs } from '../../../core/tabs.js';
import { badge, details, emptyState, fmtDate, fmtPeso } from '../../../core/ui.js';
import { getReceipt } from '../../../services/receivingService.js';
import { fillDetail } from '../components/ui-parts.js';
import { productCell } from '../../../core/productImage.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

const panel = (title, body) => h('section', { class: 'panel' }, h('div', { class: 'panel__head' }, h('h2', { class: 'panel__title', text: title })), body);
const tbl = (heads, rows, numFrom = 99) => h('div', { class: 'dt' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams dt-table' },
    h('thead', {}, h('tr', {}, heads.map((t, i) => h('th', { scope: 'col', class: i >= numFrom ? 'num' : '', text: t })))), h('tbody', {}, rows))));
const cell = (label, ...kids) => h('td', { 'data-label': label }, ...kids);

export async function mount(root, { args }) {
    const d = await getReceipt(args.id);
    const title = document.querySelector('.page-heading__title');
    const trail = document.querySelector('.page-heading__sub');
    if (trail) { trail.replaceChildren(h('a', { href: '/inventory/receiving', class: 'crumb-link', text: 'Receiving' })); }
    if (!d) {
        if (title) { title.textContent = 'Receipt not found'; }
        root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No receipt ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/inventory/receiving', text: 'Back to Receiving' }) })));
        return;
    }
    const r = d.receipt;
    canonicalizeUrlId(r.id);
    if (title) { title.textContent = r.id; }
    document.title = r.id + ' · ITAMS';
    const sum = (k) => d.lines.reduce((n, l) => n + l[k], 0);
    const value = d.lines.reduce((n, l) => n + l.accepted * l.unitCost, 0);
    const missing = Math.max(0, sum('ordered') - sum('received'));

    const overview = h('div', { class: 'detail-grid' },
        panel('Delivery', details([['Supplier', d.supplier.name], ['Contact', d.supplier.contactPerson], ['Purchase order', r.poRef], ['Delivery / invoice', r.deliveryNo], ['Delivery date', fmtDate(r.deliveryDate)],
            ['Receiving location', d.location], ['Received by', d.receivedBy], ['Notes', r.notes]])),
        panel('Outcome', details([['Ordered', String(sum('ordered'))], ['Received', String(sum('received'))], ['Accepted', h('strong', { text: String(sum('accepted')) })], ['Rejected', String(sum('rejected'))],
            ['Missing', String(missing)], ['Accepted inventory value', h('strong', { text: fmtPeso(value) })]])));

    const lines = tbl(['Product', 'Ordered', 'Received', 'Accepted', 'Rejected', 'Missing', 'Unit cost', 'Stored at'], d.lines.map((l) => h('tr', {},
        cell('Product', productCell(l.product.name, l.tracking === 'individual' ? 'Individual' : 'Quantity · ' + l.product.unit, { productId: l.product.id })),
        cell('Ordered', String(l.ordered)), cell('Received', String(l.received)), cell('Accepted', h('strong', { text: String(l.accepted) })), cell('Rejected', String(l.rejected) + (l.rejectReason ? ' · ' + l.rejectReason : '')),
        cell('Missing', String(Math.max(0, l.ordered - l.received))), cell('Unit cost', fmtPeso(l.unitCost)), cell('Stored at', l.locationName))), 1);

    const unitRows = d.lines.flatMap((l) => l.units.map((u) => h('tr', {},
        cell('Product', l.product.name), cell('Serial number', h('span', { class: 'mono', text: u.serial || '—' })), cell('Result', badge(u.result, u.result === 'Accepted' ? 'success' : 'danger')),
        cell('Asset', u.assetId ? h('a', { class: 'mono row-link', href: maskedHref('/inventory/assets', u.assetId), text: u.assetId }) : '—'),
        cell('Notes', u.result === 'Rejected' ? u.reason : (u.missingReason ? 'Serial missing: ' + u.missingReason : u.condition + ' · ' + (u.department || ''))))));
    const units = unitRows.length ? tbl(['Product', 'Serial number', 'Result', 'Asset', 'Notes'], unitRows) : emptyState({ title: 'No individually tracked units', text: 'This delivery contained only quantity-tracked supplies, so no asset records were created.' });

    const followUp = d.lines.filter((l) => l.rejected > 0 || l.ordered > l.received);
    fillDetail(root, {
        head: [
            h('span', { class: 'mono asset-head__tag', text: r.id }),
            badge(followUp.length ? 'Pending' : 'Completed', followUp.length ? 'warning' : 'success'),
            r.archivedAt ? badge('Archived', 'neutral') : null,
            h('span', { class: 'asset-head__meta', text: d.supplier.name + ' · ' + r.deliveryNo + ' · ' + fmtDate(r.deliveryDate) }),
        ],
        tabs: {
            overview: h('div', { class: 'page-body' }, overview, followUp.length ? h('div', { class: 'callout' }, h('div', {}, h('strong', { text: 'Supplier follow-up' }),
                h('ul', {}, followUp.map((l) => h('li', { text: l.product.name + ': ' + [l.rejected ? l.rejected + ' rejected' : '', l.ordered > l.received ? (l.ordered - l.received) + ' not delivered' : ''].filter(Boolean).join(', ') }))))) : null),
            items: lines,
            units: units,
        },
    });
}
