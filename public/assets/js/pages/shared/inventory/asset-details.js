import { h } from '../../../core/dom.js';
import { tabs } from '../../../core/tabs.js';
import { badge, details, timeline, emptyState, fmtDate, fmtPeso } from '../../../core/ui.js';
import { getAssetDetail } from '../../../services/inventoryService.js';
import { assetMaintenance } from '../../../services/repairService.js';
import { fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

function warranty(end, today) {
    const days = Math.round((new Date(end + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000);
    if (days < 0) { return { label: 'Expired', tone: 'neutral', note: 'Expired ' + Math.abs(days) + ' days ago' }; }
    if (days <= 30) { return { label: 'Expiring soon', tone: 'warning', note: days + ' days remaining' }; }
    return { label: 'Active', tone: 'success', note: days + ' days remaining' };
}
const panel = (title, body) => h('section', { class: 'panel' }, h('div', { class: 'panel__head' }, h('h2', { class: 'panel__title', text: title })), body);

export async function mount(root, { args }) {
    const d = await getAssetDetail(args.tag);
    const m = d ? await assetMaintenance(args.tag) : null;
    const title = document.querySelector('.page-heading__title');
    const trail = document.querySelector('.page-heading__sub');
    if (trail) { trail.replaceChildren(h('a', { href: '/inventory/assets', class: 'crumb-link', text: 'Individual Assets' })); }

    if (!d) {
        if (title) { title.textContent = 'Asset not found'; }
        document.title = 'Asset not found · ITAMS';
        root.replaceChildren(h('section', { class: 'panel' }, emptyState({
            title: 'No asset with tag ' + args.tag, text: 'The tag may be mistyped, or the record may not exist.',
            action: h('a', { class: 'btn btn-primary', href: '/inventory/assets', text: 'Back to Individual Assets' }),
        })));
        return;
    }

    const { asset: a, product: p, active } = d;
    canonicalizeUrlId(a.id);
    if (title) { title.textContent = p.name; }
    document.title = a.id + ' · ' + p.name + ' · ITAMS';
    const w = warranty(a.warrantyEnd, d.today);
    const holder = active ? active.holder + (active.holderType === 'department' ? ' (shared department)' : '') : null;

    const overview = h('div', { class: 'detail-grid' },
        panel('Equipment', equipmentDetail(p, [
            ['Asset tag', h('span', { class: 'mono', text: a.id })], ['Product model', p.name], ['Brand', p.brand], ['Category', d.category],
            ['Serial number', h('span', { class: 'mono', text: a.serial })], ['Condition', a.condition], ['Status', badge(a.status)],
        ], { size: 'detail', eager: true })),
        panel('Custody and location', details([
            ['Owning department', d.department], ['Current location', d.location], ['Current holder', holder],
            ['Contact person', active && active.contact],
            ['Assignment', active ? (active.kind === 'loan' ? 'Temporary loan' : 'Permanent') + ' · ' + active.id : null],
            ['Assigned since', active && fmtDate(active.startDate)], ['Expected return', active && active.expectedReturn ? fmtDate(active.expectedReturn) : null],
            ['Acknowledged by holder', active ? (active.acknowledged ? 'Yes' : 'Pending') : null],
        ])),
        panel('Specifications', Object.keys(p.specs).length
            ? details(Object.entries(p.specs))
            : h('p', { class: 'text-muted mb-0', text: 'No technical specifications are recorded for this model.' })),
        panel('Purchase and warranty', details([
            ['Supplier', d.supplier], ['Purchase date', fmtDate(a.purchaseDate)], ['Unit cost', fmtPeso(a.unitCost)],
            ['Warranty until', fmtDate(a.warrantyEnd)],
            ['Warranty status', h('span', {}, badge(w.label, w.tone), h('span', { class: 'dt-note', text: ' ' + w.note }))],
        ])));

    const history = d.assignments.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams' },
            h('thead', {}, h('tr', {}, ['Reference', 'Holder', 'Type', 'Start', 'Expected return', 'End', 'Status'].map((t) => h('th', { scope: 'col', text: t })))),
            h('tbody', {}, d.assignments.map((x) => h('tr', {},
                h('td', { class: 'nowrap' }, h('span', { class: 'mono', text: x.id })),
                h('td', { class: 'strong', text: x.holder + (x.holderType === 'department' ? ' (shared)' : '') }),
                h('td', { text: x.kind === 'loan' ? 'Loan' : 'Permanent' }), h('td', { class: 'nowrap', text: fmtDate(x.startDate) }),
                h('td', { class: 'nowrap', text: x.expectedReturn ? fmtDate(x.expectedReturn) : '—' }), h('td', { class: 'nowrap', text: x.endDate ? fmtDate(x.endDate) : '—' }),
                h('td', {}, badge(x.status === 'active' ? 'Active' : 'Completed')))))))
        : emptyState({ title: 'Never assigned', text: 'This unit has not been assigned to anyone yet.' });

    const mrows = [
        ...m.incidents.map((x) => ({ date: x.reportedAt, ref: x.id, href: maskedHref('/maintenance/incidents', x.id), kind: 'Incident · ' + x.type, text: x.description, status: x.status })),
        ...m.repairs.map((x) => ({ date: x.openedAt, ref: x.id, href: maskedHref('/maintenance/repairs', x.id), kind: 'Repair · ' + x.type, text: x.fault, status: x.status })),
        ...m.retirements.map((x) => ({ date: x.proposedAt, ref: x.id, href: maskedHref('/maintenance/retirement', x.id), kind: 'Retirement', text: x.reason + ' · ' + x.method, status: x.status })),
    ].sort((a, b) => b.date.localeCompare(a.date));
    const maintenance = mrows.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams' },
            h('thead', {}, h('tr', {}, ['Date', 'Reference', 'Type', 'Details', 'Status'].map((t) => h('th', { scope: 'col', text: t })))),
            h('tbody', {}, mrows.map((x) => h('tr', {}, h('td', { class: 'nowrap', text: fmtDate(x.date) }), h('td', { class: 'nowrap' }, h('a', { class: 'mono row-link', href: x.href, text: x.ref })), h('td', { class: 'nowrap', text: x.kind }), h('td', { text: x.text }), h('td', {}, badge(x.status)))))))
        : emptyState({ title: 'No maintenance records', text: 'Incidents, repairs and retirement for this unit will appear here.' });

    fillDetail(root, {
        head: [
            h('span', { class: 'mono asset-head__tag', text: a.id }),
            a.archivedAt ? badge('Archived', 'neutral') : badge(a.status),
            h('span', { class: 'asset-head__meta', text: p.brand + ' · ' + d.category + ' · S/N ' + a.serial }),
        ],
        notices: [
            a.archivedAt ? h('div', { class: 'callout' }, h('div', { text: 'This asset is archived. Its record and history are kept, and it is excluded from new assignments, transfers, repairs and retirement proposals.' })) : null,
        ],
        tabs: {
            overview: overview,
            assignments: history,
            movements: timeline(d.events),
            maintenance: maintenance,
        },
        labels: {
            maintenance: 'Maintenance history (' + (m.incidents.length + m.repairs.length + m.retirements.length) + ')',
        },
    });
}
