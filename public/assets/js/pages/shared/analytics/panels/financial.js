import { badge } from '../../../../core/ui.js';
import {
    h, asArray, asObject, toNumber, fmtNum, fmtMoney, fmtPct, fmtMonthShort, fmtDate,
    deltaNode, panelCard, kpiTile, chartBlock, inlineEmpty, notice, icon, simpleTable,
} from '../analyticsUi.js';
import { getAnalyticsFinancial } from '../../../../services/analyticsService.js';

export async function load(params) {
    return asObject(await getAnalyticsFinancial(params));
}

function kpiIcon(label) {
    const map = {
        'Total Asset Acquisition Cost': 'cash-stack',
        'Active Asset Acquisition Value': 'wallet2',
        'Total Maintenance Expenses': 'tools',
        'Total Procurement Spending': 'cart-check',
        'Lifetime Maintenance Expenses': 'graph-down',
        'Estimated Replacement Cost': 'arrow-repeat',
        'Current Asset Book Value': 'journal-check',
        'Total Accumulated Depreciation': 'calculator',
    };
    return map[label] || 'activity';
}

export function render(data, { registry }) {
    const fin = asObject(data);
    const root = h('div', { class: 'ana-stack' });
    const kpis = asArray(fin.kpis).filter((k) => k && typeof k === 'object');

    const kpiRow = h('div', { class: 'ana-kpis' }, kpis.map((k) => {
        const tile = kpiTile({
            label: k.label || 'Metric',
            value: k.value,
            unit: (k.unit && k.unit !== 'PHP') ? k.unit : '',
            icon: kpiIcon(k.label),
            money: Boolean(k.money),
            digits: Number.isInteger(toNumber(k.value)) ? 0 : 2,
            sub: k.tooltip || '',
        });
        if (k.previous !== null && k.previous !== undefined) {
            // Append delta below subtext for context.
            tile.append(h('div', { class: 'ana-kpi__delta' }, deltaNode(k)));
        }
        return tile;
    }));
    root.append(kpiRow);

    const notes = asArray(fin.notes);
    if (notes.length) {
        root.append(notice('info', 'Financial data notes.', notes.join(' '), 'info-circle'));
    }

    // Spending trend (acquisition vs procurement)
    const spend = asArray(fin.spendingTrend);
    const spendData = [
        ['Month', 'Asset acquisition (PHP)', 'Procurement spending (PHP)'],
        ...spend.map((r) => [fmtMonthShort(r.period), toNumber(r.acquisition), toNumber(r.procurement)]),
    ];
    const spendCard = chartBlock(registry, {
        title: 'Asset acquisition & procurement spending',
        icon: 'graph-up',
        sub: 'Recorded asset acquisition cost (by purchase date) and accepted procurement spending (by delivery date).',
        type: 'line',
        chartTypes: ['line', 'column', 'combo'],
        chartKey: 'financial.spending-trend',
        data: spendData,
        height: 'md',
        formats: [{ col: 1, pattern: '₱#,##0.00' }, { col: 2, pattern: '₱#,##0.00' }],
        options: (theme) => ({
            legend: { position: 'bottom', alignment: 'center' },
            colors: [theme.primary, theme.green],
            vAxis: { format: '₱#,##0' },
            hAxis: { textStyle: { fontSize: 10 } },
            series: {
                0: { color: theme.primary, lineWidth: 2.75, pointSize: 0 },
                1: { color: theme.green, lineWidth: 2.5, pointSize: 0 },
            },
        }),
        emptyTitle: 'No spending trend data',
        emptyText: 'No asset purchases or accepted receipts were recorded in the selected period.',
        notes: ['Acquisition and procurement are shown separately to avoid double-counting. Values are based on recorded dates.'],
    });

    // Maintenance expense trend
    const maint = asArray(fin.maintenanceTrend);
    const maintData = [
        ['Month', 'Maintenance cost (PHP)'],
        ...maint.map((r) => [fmtMonthShort(r.period), toNumber(r.cost)]),
    ];
    const maintCard = chartBlock(registry, {
        title: 'Maintenance expense trends',
        icon: 'tools',
        sub: 'Final cost of completed repairs by month.',
        type: 'line',
        chartTypes: ['line', 'column', 'area'],
        chartKey: 'financial.maintenance-trend',
        data: maintData,
        height: 'md',
        formats: [{ col: 1, pattern: '₱#,##0.00' }],
        options: (theme, width, chartType) => ({
            legend: { position: 'none' },
            areaFill: chartType === 'area' || chartType === 'line',
            colors: [theme.yellow],
            vAxis: { format: '₱#,##0' },
            hAxis: { textStyle: { fontSize: 10 } },
        }),
        emptyTitle: 'No maintenance expenses recorded',
        emptyText: 'No completed repairs with final cost were recorded in the selected period.',
    });

    // Value by category
    const byCat = asArray(fin.valueByCategory).map((r) => ({
        label: String(r.category_name || 'Unknown'),
        value: toNumber(r.total_value),
        count: toNumber(r.asset_count),
    })).filter((r) => r.value > 0 || r.count > 0);
    const catData = [['Category', 'Acquisition value (PHP)'], ...byCat.map((r) => [r.label, r.value])];
    const catCard = chartBlock(registry, {
        title: 'Asset value by category',
        icon: 'pie-chart',
        sub: 'Recorded acquisition value of active (non-retired/lost) assets by category.',
        type: 'bar',
        chartTypes: ['bar', 'column', 'pie'],
        chartKey: 'financial.value-by-category',
        data: catData,
        height: 'md',
        formats: [{ col: 1, pattern: '₱#,##0.00' }],
        options: (theme, width, chartType) => ({
            legend: chartType === 'pie' ? { position: 'bottom', alignment: 'center' } : { position: 'none' },
            colors: [theme.primary, theme.green, theme.yellow, theme.secondary, theme.muted, theme.red],
            hAxis: { format: '₱#,##0' },
            vAxis: { textStyle: { fontSize: 10 } },
            pieHole: chartType === 'pie' ? 0.5 : undefined,
        }),
        emptyTitle: 'No asset value data',
        emptyText: 'No active assets with recorded acquisition values were found.',
        notes: ['Values represent recorded acquisition unit cost (not depreciated book value).'],
    });

    // Department allocation
    const depts = asArray(fin.departmentAllocation).map((r) => ({
        label: String(r.department_name || 'Unassigned'),
        value: toNumber(r.total_value),
        count: toNumber(r.asset_count),
    })).filter((r) => r.value > 0 || r.count > 0);
    const deptData = [['Department', 'Acquisition value (PHP)'], ...depts.map((r) => [r.label, r.value])];
    const deptCard = chartBlock(registry, {
        title: 'Department asset allocation',
        icon: 'building',
        sub: 'Recorded acquisition value of active assets assigned to each department.',
        type: 'bar',
        chartTypes: ['bar', 'column'],
        chartKey: 'financial.department-allocation',
        data: deptData,
        height: 'md',
        formats: [{ col: 1, pattern: '₱#,##0.00' }],
        options: (theme) => ({
            legend: { position: 'none' },
            colors: [theme.primary],
            hAxis: { format: '₱#,##0' },
            vAxis: { textStyle: { fontSize: 10 } },
        }),
        emptyTitle: 'No department allocation data',
        emptyText: 'No active department-assigned assets with recorded values were found.',
    });

    root.append(h('div', { class: 'ana-layout' },
        h('div', { class: 'ana-main-col' }, spendCard, maintCard),
        h('div', { class: 'ana-side-col' }, catCard, deptCard)));

    // Most expensive assets to maintain
    const expensive = asArray(fin.mostExpensiveAssets);
    const expCard = panelCard({
        title: 'Most expensive assets to maintain',
        icon: 'cash-coin',
        sub: 'Completed repair cost in the selected period (ranked by total cost).',
        meta: expensive.length ? `${expensive.length} asset(s)` : null,
    }, expensive.length ? simpleTable([
        { label: 'Asset', render: (r) => String(r.asset_id || '') },
        { label: 'Product', render: (r) => String(r.product_name || '') },
        { label: 'Repairs', align: 'right', render: (r) => fmtNum(toNumber(r.repair_count)) },
        { label: 'Total cost', align: 'right', render: (r) => fmtMoney(r.total_cost) },
        { label: 'Last maintenance', align: 'right', render: (r) => r.last_maintenance_at ? fmtDate(String(r.last_maintenance_at).slice(0, 10)) : '—' },
    ], expensive, { tableLabel: 'Most expensive assets to maintain', emptyText: 'No completed repair costs in the selected period.' }) : inlineEmpty('No completed repair costs recorded in the selected period.', 'tools'));

    // Replacement candidates
    const repl = asArray(fin.replacementCandidates);
    const replCard = panelCard({
        title: 'Estimated replacement requirements',
        icon: 'arrow-repeat',
        sub: 'Assets with replacement signals based on recorded condition, warranty, and repair history (estimate only).',
        meta: repl.length ? `${repl.length} candidate(s)` : null,
    }, repl.length ? simpleTable([
        { label: 'Asset', render: (r) => String(r.assetId || '') },
        { label: 'Product', render: (r) => String(r.productName || '') },
        { label: 'Condition', render: (r) => String(r.condition || '—') },
        { label: 'Repairs', align: 'right', render: (r) => fmtNum(toNumber(r.repairCount)) },
        { label: 'Repair cost', align: 'right', render: (r) => fmtMoney(r.totalRepairCost) },
        { label: 'Recorded unit cost', align: 'right', render: (r) => fmtMoney(r.unitCost) },
    ], repl.slice(0, 10), { tableLabel: 'Replacement candidates', emptyText: 'No replacement-signal assets detected.' }) : inlineEmpty('No assets currently meet the replacement-signal heuristic.', 'check2-circle'));

    root.append(h('div', { class: 'ana-pair' }, expCard, replCard));

    // Unsupported / unavailable states
    const unsupported = asObject(fin.unsupported);
    const unCards = Object.entries(unsupported).map(([key, val]) => {
        const v = asObject(val);
        const labels = {
            bookValue: 'Current Asset Book Value',
            accumulatedDepreciation: 'Total Accumulated Depreciation',
            depreciationTrend: 'Asset Depreciation Trends',
        };
        return h('div', { class: 'ana-unavailable' },
            h('div', { class: 'ana-unavailable__head' }, icon('info-circle'), h('strong', { text: labels[key] || key })),
            h('p', { class: 'ana-unavailable__text', text: String(v.reason || 'Not available.') }));
    });
    if (unCards.length) {
        root.append(panelCard({
            title: 'Unavailable financial metrics',
            icon: 'shield-exclamation',
            sub: 'These metrics require accounting policy fields that are not configured in the current database schema.',
        }, h('div', { class: 'ana-unavailable-grid' }, ...unCards)));
    }

    // Financial insights
    const insights = asArray(fin.insights).filter((it) => it && typeof it === 'object');
    if (insights.length) {
        const list = h('div', { class: 'ana-insights' }, insights.map((item) => {
            const toneKey = ['danger','warning','info','success'].includes(String(item.tone)) ? String(item.tone) : 'info';
            const tone = {
                danger: { label: 'Attention', badge: 'danger', glyph: 'exclamation-triangle' },
                warning: { label: 'Watch', badge: 'warning', glyph: 'exclamation-circle' },
                info: { label: 'Information', badge: 'indigo', glyph: 'info-circle' },
                success: { label: 'Healthy', badge: 'success', glyph: 'check2-circle' },
            }[toneKey];
            return h('article', { class: 'ana-insight ana-insight--' + toneKey },
                h('div', { class: 'ana-insight__head' },
                    h('h3', { class: 'ana-insight__title' }, icon(tone.glyph), h('span', { text: String(item.title || 'Insight') })),
                    badge(tone.label, tone.badge)),
                h('p', { class: 'ana-insight__message', text: String(item.message || '') }),
                h('div', { class: 'ana-insight__action' },
                    h('span', { class: 'ana-insight__action-label', text: 'Recommended action' }),
                    h('p', { class: 'ana-insight__action-text', text: String(item.action || '—') })));
        }));
        root.append(panelCard({
            title: 'Financial insights',
            icon: 'lightbulb',
            sub: 'Rule-based financial signals generated from recorded acquisition, maintenance, and procurement data.',
            meta: `${fmtNum(insights.length)} item${insights.length === 1 ? '' : 's'}`,
        }, list));
    }

    return root;
}
