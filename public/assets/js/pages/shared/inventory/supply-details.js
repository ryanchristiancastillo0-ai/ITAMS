import { h } from '../../../core/dom.js';
import { tabs } from '../../../core/tabs.js';
import { dataTable } from '../../../core/dataTable.js';
import { formModal } from '../../../core/form.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, fmtDate, fmtPeso, plural } from '../../../core/ui.js';
import { getSupplyDetail, setMinimumStock } from '../../../services/supplyService.js';
import { fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { canonicalizeUrlId } from '../../../core/idMask.js';

const panel = (title, body, action) => h('section', { class: 'panel' }, h('div', { class: 'panel__head' }, h('h2', { class: 'panel__title', text: title }), action || null), body);
const signed = (n) => (n > 0 ? '+' + n : String(n));

export async function mount(root, { args }) {
    const title = document.querySelector('.page-heading__title');
    const trail = document.querySelector('.page-heading__sub');
    if (trail) { trail.replaceChildren(h('a', { href: '/inventory/supplies', class: 'crumb-link', text: 'Consumable Supplies' })); }

    async function render() {
        const d = await getSupplyDetail(args.id);
        if (!d) {
            if (title) { title.textContent = 'Supply not found'; }
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({
                title: 'No supply with ID ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/inventory/supplies', text: 'Back to Consumable Supplies' }),
            })));
            return;
        }
        canonicalizeUrlId(d.product.id);
        const p = d.product;
        if (title) { title.textContent = p.name; }
        document.title = p.name + ' · ITAMS';

        const editMin = h('button', { type: 'button', class: 'btn btn-light btn-sm', onclick: () => changeMinimum(d), text: 'Change minimum' });
        const balanceTable = d.balances.length
            ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams' },
                h('thead', {}, h('tr', {}, ['Storage location', 'Quantity'].map((t, i) => h('th', { scope: 'col', class: i ? 'num' : '', text: t })))),
                h('tbody', {}, d.balances.map((b) => h('tr', {}, h('td', { class: 'strong', text: b.location }), h('td', { class: 'num' }, h('strong', { text: b.qty + ' ' + plural(b.qty, p.unit) })))))))
            : emptyState({ title: 'No balances', text: 'This product has not been stored anywhere yet.' });

        const overview = h('div', { class: 'detail-grid' },
            panel('Stock summary', equipmentDetail(p, [
                ['On hand', h('strong', { text: d.qty + ' ' + plural(d.qty, p.unit) })], ['Minimum stock', String(d.min)], ['Status', badge(d.status)],
                ['Category', d.category], ['Brand', p.brand], ['Unit of measure', p.unit], ['Unit cost', fmtPeso(p.unitCost)], ['Stock value', fmtPeso(d.qty * p.unitCost)],
            ], { size: 'detail', eager: true }), editMin),
            panel('Balance by storage location', balanceTable));

        const moves = dataTable({
            entity: 'movements', rows: d.movements, csvName: `itams-stock-movements-${p.id}.csv`, searchPlaceholder: 'Search reference or note…',
            searchText: (m) => [m.reference, m.note, m.location, m.type].join(' '), defaultSort: { key: 'date', dir: 'desc' }, pageSize: 8,
            filters: [
                { key: 'type', label: 'Type', options: [...new Set(d.movements.map((m) => m.type))], get: (m) => m.type },
                { key: 'loc', label: 'Location', options: [...new Set(d.movements.map((m) => m.location))], get: (m) => m.location },
            ],
            columns: [
                { key: 'date', label: 'Date', value: (m) => m.date, className: 'nowrap', render: (m) => fmtDate(m.date), csvValue: (m) => m.date },
                { key: 'reference', label: 'Reference', value: (m) => m.reference, className: 'nowrap', render: (m) => h('span', { class: 'mono', text: m.reference }) },
                { key: 'type', label: 'Type', value: (m) => m.type, className: 'nowrap' },
                { key: 'location', label: 'Location', value: (m) => m.location },
                { key: 'qty', label: 'Change', value: (m) => m.qty, className: 'nowrap num', render: (m) => h('strong', { class: m.qty < 0 ? 'qty-out' : 'qty-in', text: signed(m.qty) }) },
                { key: 'before', label: 'Before', value: (m) => m.before, className: 'nowrap num' },
                { key: 'after', label: 'After', value: (m) => m.after, className: 'nowrap num' },
                { key: 'note', label: 'Note', value: (m) => m.note },
            ],
        });

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: p.id }),
                badge(d.status),
                p.active === false ? badge('Inactive', 'neutral') : null,
                h('span', { class: 'asset-head__meta', text: d.qty + ' on hand · minimum ' + d.min + ' · ' + p.unit }),
            ],
            tabs: {
                overview: overview,
                movements: moves.el,
            },
        });
    }

    function changeMinimum(d) {
        formModal({
            title: 'Change minimum stock', submitLabel: 'Save minimum', size: 'sm',
            intro: 'Stock below this level is shown as Low Stock for ' + d.product.name + '.',
            fields: [{ name: 'min', label: 'Minimum stock (in ' + plural(2, d.product.unit) + ')', type: 'number', required: true, min: 0, max: 100000, step: 1, integer: true, value: d.min }],
            onSubmit: async (v) => { await setMinimumStock(d.product.id, v.min); },
        }).result.then(async (ok) => { if (ok) { await render(); toast('Minimum stock updated.'); } });
    }

    await render();
}
