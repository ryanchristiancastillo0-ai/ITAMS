import {
    h, asArray, asObject, toNumber, fmtNum, fmtMoney, fmtDate, fmtMonthShort, icon,
    panelCard, kpiTile, notice, statCell, chartBlock, chartFigure, inlineEmpty,
    bindDisclosure, simpleTable, foldTop, chartTypeSwitcher, storedChartType,
} from '../analyticsUi.js';
import { getAnalyticsMaintenance } from '../../../../services/analyticsService.js';
import { nextId } from '../../../../core/dom.js';

export async function load(params) {
    return asObject(await getAnalyticsMaintenance(params));
}

function repairPerformanceCard(registry, data) {
    const rows = asArray(data.trend).filter((r) => r && typeof r === 'object');
    const kpis = asObject(data.kpis);
    const costRestricted = kpis.cost === null || kpis.cost === undefined || kpis.costRestricted === true;
    const title = costRestricted ? 'Repair activity' : 'Repair activity & maintenance cost';
    const sub = costRestricted
        ? 'Monthly repairs opened, completed and pending workload trends.'
        : 'Monthly repairs opened, completed and pending alongside completed-repair cost.';
    if (!rows.length) {
        return panelCard({ title, icon: 'wrench-adjustable', sub },
            chartFigure(registry, {
                title, data: [],
                emptyTitle: 'No repair activity recorded',
                emptyText: 'No repairs were opened or completed in the selected period.',
            }));
    }

    const avgDays = kpis.avgDays === null || kpis.avgDays === undefined ? 'N/A' : fmtNum(toNumber(kpis.avgDays), 1);
    const stats = [
        statCell('Opened', fmtNum(toNumber(kpis.opened)), 'In selected period', { stat: 'activity', active: true }),
        statCell('Completed', fmtNum(toNumber(kpis.completed)), 'In selected period', { stat: 'activity', active: true }),
        statCell('Pending', fmtNum(toNumber(kpis.pending)), 'Current backlog', { stat: 'activity', active: true }),
        ...(!costRestricted ? [statCell('Maintenance cost', fmtMoney(kpis.cost), 'Completed repairs', { stat: 'cost' })] : []),
        statCell('Avg resolution', avgDays === 'N/A' ? 'N/A' : `${avgDays} days`, 'Open to completion', { stat: 'neutral' }),
    ];

    const host = h('div', { class: 'ana-chart-host' });
    let mode = 'activity';
    const typeHost = h('div', { class: 'ana-chart-typeswitch' });
    const chartTypesByMode = { activity: ['combo', 'line', 'column'], cost: ['line', 'column'] };
    const chartTypeState = {
        activity: storedChartType('maintenance.activity', chartTypesByMode.activity, 'combo'),
        cost: storedChartType('maintenance.cost', chartTypesByMode.cost, 'line'),
    };
    let typeSwitcher = null;
    const renderTypeSwitcher = () => {
        typeSwitcher = chartTypeSwitcher({
            types: chartTypesByMode[mode],
            value: chartTypeState[mode],
            storageKey: 'maintenance.' + mode,
            label: title + ' visualization type',
            onChange: (nextType) => {
                chartTypeState[mode] = nextType;
                draw();
            },
        });
        typeHost.replaceChildren(typeSwitcher ? typeSwitcher.el : '');
    };
    const options = costRestricted
        ? [{ value: 'activity', label: 'Activity' }]
        : [{ value: 'activity', label: 'Activity' }, { value: 'cost', label: 'Cost' }];
    const buttons = options.map((o) => h('button', {
        type: 'button',
        class: 'ana-seg__btn' + (o.value === mode ? ' is-active' : ''),
        'aria-pressed': o.value === mode ? 'true' : 'false',
        dataset: { mode: o.value },
        text: o.label,
    }));
    const seg = h('div', { class: 'ana-seg', role: 'group', 'aria-label': 'Maintenance chart metric' }, buttons);

    const syncStats = () => {
        stats.forEach((node) => {
            const key = node.dataset.stat;
            const active = mode === 'cost' ? key === 'cost' : key === 'activity';
            node.classList.toggle('is-active', active);
        });
    };

    const draw = () => {
        buttons.forEach((b) => {
            const on = b.dataset.mode === mode;
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        syncStats();
        if (mode === 'cost') {
            const dataRows = [
                ['Month', 'Repair cost (PHP)'],
                ...rows.map((r) => [fmtMonthShort(String(r.ym || '')), toNumber(r.cost)]),
            ];
            const costType = chartTypeState.cost;
            host.replaceChildren(chartFigure(registry, {
                type: costType,
                data: dataRows,
                height: 'md',
                title: `${title}: maintenance cost by month`,
                chartKey: 'maintenance.cost',
                formats: [{ col: 1, pattern: '\u20B1#,##0.00' }],
                options: (theme) => ({
                    legend: { position: 'none' },
                    areaFill: costType === 'line',
                    colors: [theme.primary],
                    vAxis: { format: '\u20B1#,##0' },
                    hAxis: { textStyle: { fontSize: 10 } },
                }),
            }));
            return;
        }
        const dataRows = [
            ['Month', 'Opened', 'Completed', 'Pending'],
            ...rows.map((r) => [fmtMonthShort(String(r.ym || '')), toNumber(r.opened), toNumber(r.completed), toNumber(r.pending)]),
        ];
        const activityType = chartTypeState.activity;
        host.replaceChildren(chartFigure(registry, {
            type: activityType,
            data: dataRows,
            height: 'md',
            title: `${title}: opened, completed and pending repairs by month`,
            chartKey: 'maintenance.activity',
            options: (theme) => ({
                legend: { position: 'bottom', alignment: 'center' },
                areaFill: activityType === 'line',
                colors: [theme.primary, theme.green, theme.yellow],
                series: {
                    0: { color: theme.primary },
                    1: { color: theme.green },
                    2: {
                        color: theme.yellow,
                        ...(activityType === 'combo' || activityType === 'line'
                            ? { type: 'line', lineWidth: 2.75, pointSize: 0, curveType: 'function' }
                            : { type: 'bars' }),
                    },
                },
                vAxis: { format: 'short' },
                hAxis: { textStyle: { fontSize: 10 } },
            }),
        }));
    };
    buttons.forEach((btn) => btn.addEventListener('click', () => {
        if (mode === btn.dataset.mode) { return; }
        mode = btn.dataset.mode;
        renderTypeSwitcher();
        draw();
    }));
    renderTypeSwitcher();
    draw();

    return panelCard({ title, icon: 'wrench-adjustable', sub, tools: h('div', { class: 'ana-card__toolgroup' }, typeHost, seg) },
        h('div', { class: 'ana-stats' }, stats),
        host,
        h('ul', { class: 'ana-notes' },
            h('li', { text: 'Activity view plots opened and completed repairs as columns with pending repairs as a line.' }),
            ...(!costRestricted ? [h('li', { text: 'Cost view plots final costs for repairs completed in each month (PHP).' })] : [])));
}

function categoryCard(registry, data) {
    const rows = asArray(data.byCategory).map((r) => ({
        label: String(r.category_name || 'Unknown category'),
        value: toNumber(r.repair_count),
        cost: toNumber(r.total_cost),
    }));
    const folded = foldTop(rows, 8, 'Other categories');
    const chartData = [
        ['Category', 'Repairs'],
        ...folded.map((r) => [r.label, r.value]),
    ];
    const totalRepairs = rows.reduce((sum, r) => sum + r.value, 0);
    return chartBlock(registry, {
        title: 'Repairs by category',
        icon: 'pie-chart',
        sub: 'Repair count by equipment category in the selected period.',
        type: 'bar',
        chartTypes: ['bar', 'column'],
        chartKey: 'maintenance.categories',
        data: rows.length ? chartData : [['Category', 'Repairs']],
        height: 'md',
        options: (theme) => ({
            legend: { position: 'none' },
            colors: [theme.primary],
            hAxis: { format: 'short' },
            vAxis: { textStyle: { fontSize: 10 } },
        }),
        notes: ['Top 7 categories are charted individually and the remainder are grouped as Other. The full category cost table and exports contain every category.'],
        emptyTitle: 'No categorized repairs',
        emptyText: 'No repairs were recorded against categorized assets in the selected period.',
    });
}

function frequentAssetsCard(data) {
    const rows = asArray(data.frequentAssets);
    const list = h('div', { class: 'ana-expand' });
    if (!rows.length) {
        list.append(inlineEmpty('No asset had a repair in the selected period.', 'tools'));
        return panelCard({
            title: 'Frequently repaired assets',
            icon: 'tools',
            sub: 'Expand an asset to inspect its repair count and cost context.',
        }, list);
    }
    const maxRepairs = Math.max(1, ...rows.map((r) => toNumber(r.repair_count)));
    const maxCost = Math.max(1, ...rows.map((r) => toNumber(r.total_cost)));

    const bar = (label, widthPct, fillClass, text) => h('div', { class: 'ana-dist__row' },
        h('span', { class: 'ana-dist__label', text: label }),
        h('div', { class: 'ana-dist__track', 'aria-hidden': 'true' },
            h('span', { class: 'ana-dist__fill ' + fillClass, style: `width:${(widthPct > 0 ? Math.max(2, Math.min(100, widthPct)) : 0).toFixed(1)}%` })),
        h('span', { class: 'ana-dist__num', text }));

    rows.forEach((row, index) => {
        const panelId = nextId('ana-asset-detail');
        const count = toNumber(row.repair_count);
        const hasCost = row.total_cost !== null && row.total_cost !== undefined;
        const cost = toNumber(row.total_cost);
        const panel = h('div', { class: 'ana-expand__panel', id: panelId, hidden: true },
            h('div', { class: 'ana-dist', role: 'group', 'aria-label': `Repair context for asset ${row.asset_id || ''}` },
                bar('Repairs vs top asset', (count / maxRepairs) * 100, '', `${fmtNum(count)} repair(s)`),
                ...(hasCost ? [bar('Cost vs top asset', (cost / maxCost) * 100, 'ana-dist__fill--green', fmtMoney(cost))] : [])),
            h('div', { class: 'ana-detail-grid' },
                h('div', { class: 'ana-detail-cell' },
                    h('p', { class: 'ana-detail-cell__label', text: 'Product' }),
                    h('p', { class: 'ana-detail-cell__value', text: String(row.product_name || 'Unknown product') })),
                h('div', { class: 'ana-detail-cell' },
                    h('p', { class: 'ana-detail-cell__label', text: 'Last repair' }),
                    h('p', { class: 'ana-detail-cell__value', text: row.last_repair_at ? fmtDate(String(row.last_repair_at).slice(0, 10)) : '\u2014' })),
                h('div', { class: 'ana-detail-cell' },
                    h('p', { class: 'ana-detail-cell__label', text: 'Repair count' }),
                    h('p', { class: 'ana-detail-cell__value', text: fmtNum(count) })),
                ...(hasCost ? [h('div', { class: 'ana-detail-cell' },
                    h('p', { class: 'ana-detail-cell__label', text: 'Total repair cost' }),
                    h('p', { class: 'ana-detail-cell__value', text: fmtMoney(cost) }))] : [])),
            h('p', { class: 'ana-muted', text: hasCost
                ? 'Bars compare this asset with the most-repaired asset and highest repair cost among the frequently repaired assets listed for this period.'
                : 'Bars compare this asset with the most-repaired asset among the frequently repaired assets listed for this period.' }));

        const toggle = h('button', {
            type: 'button',
            class: 'ana-expand__toggle',
            'aria-expanded': 'false',
            'aria-controls': panelId,
        },
        h('span', { class: 'ana-expand__rank', 'aria-hidden': 'true', text: String(index + 1) }),
        h('span', { class: 'ana-expand__main' },
            h('span', { class: 'ana-expand__name', text: String(row.asset_id || 'Unknown asset') }),
            h('span', { class: 'ana-expand__meta', text: String(row.product_name || 'Unknown product') })),
        h('span', { class: 'ana-expand__side' },
            h('span', { class: 'ana-expand__value', text: `${fmtNum(count)} repair${count === 1 ? '' : 's'}` }),
            ...(hasCost ? [h('span', { class: 'ana-expand__sub', text: fmtMoney(cost) })] : [])),
        icon('chevron-down', 'ana-expand__chevron'));
        bindDisclosure(toggle, panel);
        list.append(h('div', { class: 'ana-expand__item' }, toggle, panel));
    });

    return panelCard({
        title: 'Frequently repaired assets',
        icon: 'tools',
        sub: 'Assets with the most repairs in the selected period. Expand a row for cost and recency context.',
        meta: `${rows.length} asset${rows.length === 1 ? '' : 's'}`,
    }, list);
}

export function render(data, { registry }) {
    const maintenance = asObject(data);
    const kpis = asObject(maintenance.kpis);
    const root = h('div', { class: 'ana-stack' });

    const costRestricted = kpis.cost === null || kpis.cost === undefined || kpis.costRestricted === true;
    const tiles = [
        kpiTile({
            label: 'Repairs opened', value: toNumber(kpis.opened), unit: 'repairs',
            icon: 'wrench-adjustable', sub: 'Opened in the selected period',
        }),
        kpiTile({
            label: 'Repairs completed', value: toNumber(kpis.completed), unit: 'repairs',
            icon: 'check2-circle', sub: 'Completed in the selected period',
        }),
        kpiTile({
            label: 'Pending repairs', value: toNumber(kpis.pending), unit: 'repairs',
            icon: 'hourglass-split', sub: 'Current Requested / In Progress / Awaiting Parts',
        }),
        ...(!costRestricted ? [kpiTile({
            label: 'Maintenance cost', value: toNumber(kpis.cost), money: true,
            icon: 'cash-stack', sub: 'Final cost of completed repairs in range',
        })] : []),
        kpiTile({
            label: 'Avg resolution', value: kpis.avgDays === null || kpis.avgDays === undefined ? 'N/A' : toNumber(kpis.avgDays),
            digits: 1, unit: kpis.avgDays === null || kpis.avgDays === undefined ? '' : 'days',
            icon: 'clock-history', sub: 'Open-to-completion for completed repairs',
        }),
        kpiTile({
            label: 'Repeat-repair assets', value: toNumber(kpis.repeatAssets), unit: 'assets',
            icon: 'arrow-repeat', sub: 'More than one repair in the selected period',
        }),
    ];
    root.append(h('div', { class: 'ana-kpis' }, tiles));

    if (toNumber(kpis.pending) > 0) {
        root.append(notice('info', 'Current maintenance backlog.',
            `${fmtNum(kpis.pending)} repair(s) are currently Requested, In Progress or Awaiting Parts. Pending counts are a point-in-time snapshot, not limited to the selected date range.`));
    }

    const performance = repairPerformanceCard(registry, maintenance);
    const category = categoryCard(registry, maintenance);
    const frequent = frequentAssetsCard(maintenance);

    const categoryRows = asArray(maintenance.byCategory).map((r) => ({
        label: String(r.category_name || 'Unknown category'),
        repairs: toNumber(r.repair_count),
        cost: r.total_cost === null || r.total_cost === undefined ? null : toNumber(r.total_cost),
    }));
    const totalRepairs = categoryRows.reduce((sum, r) => sum + r.repairs, 0);
    const hasCategoryCost = categoryRows.some((r) => r.cost !== null);
    const tableCard = categoryRows.length
        ? h('details', { class: 'ana-details' },
            h('summary', { class: 'ana-details__summary' }, hasCategoryCost ? 'View category cost detail' : 'View category repair detail'),
            simpleTable([
                { label: 'Category', render: (r) => r.label },
                { label: 'Repairs', align: 'right', render: (r) => fmtNum(r.repairs) },
                ...(hasCategoryCost ? [{ label: 'Total cost', align: 'right', render: (r) => fmtMoney(toNumber(r.cost)) }] : []),
                { label: 'Repair share', align: 'right', render: (r) => fmtNum(totalRepairs > 0 ? (r.repairs / totalRepairs) * 100 : 0, 1) + '%' },
            ], categoryRows, { tableLabel: 'Repairs by category detail' }))
        : null;

    const leftCol = h('div', { class: 'ana-main-col' },
        performance,
        category,
        tableCard ? panelCard({ title: 'Category cost detail', icon: 'cash-stack', sub: 'Repair counts, costs and share by category.' }, tableCard) : null);

    root.append(h('div', { class: 'ana-layout' }, leftCol, h('div', { class: 'ana-side-col' }, frequent)));
    return root;
}
