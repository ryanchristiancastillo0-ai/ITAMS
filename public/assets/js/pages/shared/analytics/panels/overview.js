import {
    h, asArray, asObject, toNumber, fmtNum, fmtMoney, fmtPct, deltaNode, icon,
    panelCard, kpiTile, chartBlock, contributionBlock, rankingList, simpleTable,
    movementPerformance, inlineEmpty,
} from '../analyticsUi.js';
import { getAnalyticsOverview, getAnalyticsInventory } from '../../../../services/analyticsService.js';

export async function load(params) {
    const [overview, inventory] = await Promise.all([
        getAnalyticsOverview(params),
        getAnalyticsInventory(params),
    ]);
    return { overview: asObject(overview), inventory: asObject(inventory) };
}

function deltaShort(k) {
    if (k.change === null || k.change === undefined) {
        return k.previous === null || k.previous === undefined ? 'Current snapshot' : 'New vs zero baseline';
    }
    const c = toNumber(k.change);
    return `${c > 0 ? '+' : ''}${fmtNum(c, 1)}% vs previous`;
}

function kpiIcon(label) {
    const map = {
        'Available Stock': 'boxes',
        'Low Stock Products': 'exclamation-triangle',
        'Out of Stock': 'exclamation-triangle',
        'Products Needing Reorder': 'arrow-repeat',
        'Supply Consumption': 'activity',
        'Active Assets': 'collection',
        'Pending Maintenance': 'tools',
        'Completed Repairs': 'wrench-adjustable',
        'Maintenance Expense': 'cash-stack',
        'Forecast Demand (30d)': 'graph-up-arrow',
    };
    return map[label] || 'activity';
}

function kpiText(k) {
    if (k.money) { return fmtMoney(k.value); }
    const n = toNumber(k.value);
    return fmtNum(n, Number.isInteger(n) ? 0 : 1);
}

function kpiUnit(k) {
    if (k.money || !k.unit || k.unit === 'PHP') { return ''; }
    return String(k.unit);
}

function summarySection(ov) {
    const kpis = asArray(ov.kpis).filter((k) => k && typeof k === 'object');
    if (!kpis.length) {
        return panelCard({ title: 'Performance summary', icon: 'speedometer2' },
            inlineEmpty('No summary indicators are available for the selected filters.', 'speedometer2'));
    }
    const primary = kpis.find((k) => k.label === 'Supply Consumption') || kpis[0];
    const rest = kpis.filter((k) => k !== primary);
    const support = [];
    const preferred = [
        'Available Stock', 'Low Stock Products', 'Products Needing Reorder',
        'Pending Maintenance', 'Completed Repairs', 'Maintenance Expense',
    ];
    preferred.forEach((label) => {
        const idx = rest.findIndex((k) => k.label === label);
        if (idx >= 0) { support.push(rest.splice(idx, 1)[0]); }
    });
    while (support.length < 6 && rest.length > 3) { support.push(rest.shift()); }
    const remaining = rest.slice(0, Math.max(0, rest.length));

    const primaryNode = h('div', { class: 'ana-summary__primary' },
        icon('graph-up-arrow', 'ana-summary__glyph'),
        h('p', { class: 'ana-summary__context', text: 'Primary metric' }),
        h('p', { class: 'ana-summary__label' }, icon('activity'), h('span', { text: primary.label || 'Performance' })),
        h('div', { class: 'ana-summary__value' },
            kpiText(primary),
            kpiUnit(primary) ? h('span', { class: 'ana-summary__unit', text: kpiUnit(primary) }) : null),
        h('div', { class: 'ana-summary__delta' }, deltaNode(primary)),
        primary.tooltip ? h('p', { class: 'ana-summary__note', text: primary.tooltip }) : null);

    const supportNode = h('div', { class: 'ana-summary__grid' }, support.map((k) => {
        const tone = ['warning', 'danger', 'success'].includes(k.tone) ? k.tone : 'neutral';
        return h('div', { class: 'ana-mini', title: k.tooltip || '' },
            h('p', { class: 'ana-mini__label' },
                h('span', { class: 'ana-mini__dot' + (tone !== 'neutral' ? ' ana-mini__dot--' + tone : ''), 'aria-hidden': 'true' }),
                h('span', { text: k.label || 'Indicator' })),
            h('div', { class: 'ana-mini__value' },
                kpiText(k),
                kpiUnit(k) ? h('span', { class: 'ana-mini__unit', text: kpiUnit(k) }) : null),
            h('p', { class: 'ana-mini__sub', text: deltaShort(k) }));
    }));

    const nodes = [
        h('section', { class: 'panel ana-summary', 'aria-label': 'Unified performance summary' }, primaryNode, supportNode),
    ];
    if (remaining.length) {
        nodes.push(h('div', { class: 'ana-kpis' }, remaining.map((k) => kpiTile({
            label: k.label || 'Indicator',
            value: k.value,
            unit: kpiUnit(k),
            icon: kpiIcon(k.label),
            money: Boolean(k.money),
            digits: Number.isInteger(toNumber(k.value)) ? 0 : 1,
            sub: deltaShort(k),
        }))));
    }
    return nodes;
}

function contributionCard(inv) {
    const deptRows = asArray(inv.departmentConsumption);
    const deptItems = deptRows.map((r) => ({
        label: r.department_name || 'Unassigned',
        value: toNumber(r.issued_qty),
    })).filter((r) => r.value > 0);
    const productRows = asArray(inv.topRequested);
    const useDepartments = deptItems.length > 0;
    const items = useDepartments
        ? deptItems
        : productRows.map((r) => ({ label: r.name || 'Unknown product', value: toNumber(r.requested_qty) }));

    const total = items.reduce((sum, r) => sum + r.value, 0);
    const body = [
        contributionBlock(items, { unit: 'units', limit: 7, otherLabel: 'Other departments' }),
    ];

    if (useDepartments && deptRows.length) {
        const columns = [
            { label: 'Department', render: (r) => r.department_name || 'Unassigned' },
            { label: 'Issued qty', align: 'right', render: (r) => fmtNum(toNumber(r.issued_qty)) },
            { label: 'Issuances', align: 'right', render: (r) => fmtNum(toNumber(r.issuance_count)) },
            { label: 'Share', align: 'right', render: (r) => fmtPct(total > 0 ? (toNumber(r.issued_qty) / total) * 100 : 0) },
        ];
        body.push(h('details', { class: 'ana-details' },
            h('summary', { class: 'ana-details__summary' }, 'Functional view details'),
            simpleTable(columns, deptRows, { tableLabel: 'Department consumption detail' })));
    } else if (productRows.length) {
        const columns = [
            { label: 'Product', render: (r) => r.name || 'Unknown' },
            { label: 'Category', render: (r) => r.category_name || 'Uncategorized' },
            { label: 'Requests', align: 'right', render: (r) => fmtNum(toNumber(r.request_count)) },
            { label: 'Requested qty', align: 'right', render: (r) => fmtNum(toNumber(r.requested_qty)) },
            { label: 'Approved qty', align: 'right', render: (r) => fmtNum(toNumber(r.approved_qty)) },
        ];
        body.push(h('details', { class: 'ana-details' },
            h('summary', { class: 'ana-details__summary' }, 'Functional view details'),
            simpleTable(columns, productRows, { tableLabel: 'Product request detail' })));
    }

    return panelCard({
        title: useDepartments ? 'Consumption by department' : 'Requested quantity by product',
        icon: 'pie-chart',
        sub: useDepartments
            ? 'Horizontal share of completed issuance quantity in the selected period.'
            : 'Completed issuances are absent; showing the share of requested quantity by product.',
    }, ...body);
}

export function render(data, { registry }) {
    const ov = asObject(data?.overview);
    const inv = asObject(data?.inventory);
    const root = h('div', { class: 'ana-stack' });
    summarySection(ov).forEach((node) => root.append(node));

    const movement = movementPerformance(registry, inv.movementTrend, {
        title: 'Stock movement performance',
        icon: 'bar-chart',
        sub: 'Recorded receipts, completed issuances and returns by month.',
    });
    const contribution = contributionCard(inv);

    const statusRows = asArray(inv.statusDistribution).filter((r) => toNumber(r.value) > 0);
    const statusData = [
        ['Status', 'Count'],
        ...statusRows.map((r) => [String(r.label ?? 'Unknown'), toNumber(r.value)]),
    ];
    const statusCard = chartBlock(registry, {
        title: 'Inventory status distribution',
        icon: 'pie-chart',
        sub: 'Active asset statuses and consumable stock health.',
        type: 'pie',
        data: statusData,
        height: 'md',
        options: {
            pieHole: 0.56,
            legend: { position: 'bottom', alignment: 'center', textStyle: { fontSize: 10 } },
            chartArea: { left: 4, right: 4, top: 6, bottom: 56 },
            pieSliceText: 'none',
        },
        emptyTitle: 'No inventory statuses recorded',
        emptyText: 'No active assets or quantity-tracked consumable products were found.',
        notes: ['Asset counts come from the asset register; supply health uses on-hand balances for active consumables.'],
    });

    const topRequested = asArray(inv.topRequested);
    const rankingCard = panelCard({
        title: 'Most requested products',
        icon: 'list-ul',
        sub: 'Ranked by requested quantity in the selected period.',
        meta: topRequested.length ? `Top ${Math.min(5, topRequested.length)} of ${topRequested.length}` : null,
    }, rankingList(topRequested, {
        valueKey: 'requested_qty',
        limit: 5,
        unit: 'units',
        secondary: (r) => `${r.category_name || 'Uncategorized'} \u00B7 ${fmtNum(toNumber(r.request_count))} request(s) \u00B7 ${fmtNum(toNumber(r.approved_qty))} approved`,
        emptyText: 'No product requests were recorded in the selected period.',
    }));

    root.append(h('div', { class: 'ana-layout' },
        h('div', { class: 'ana-main-col' }, movement, contribution),
        h('div', { class: 'ana-side-col' }, statusCard, rankingCard)));

    return root;
}
