import {
    h, asArray, asObject, toNumber, fmtNum, fmtDate, fmtMonthShort,
    parseDate, addDays, methodLabel, panelCard, kpiTile, notice, chartBlock,
    inlineEmpty, icon,
} from '../analyticsUi.js';
import { getAnalyticsDemand } from '../../../../services/analyticsService.js';

export async function load(params) {
    return asObject(await getAnalyticsDemand(params));
}

function shortMethod(method) {
    const map = {
        weighted_moving_average: 'Weighted MA + trend',
        linear_trend: 'Linear trend',
        moving_average: 'Rolling moving average',
    };
    return map[method] || 'Moving average';
}

function calendarHeatmap(range, calendar) {
    const start = String(range?.start || '');
    const end = String(range?.end || '');
    const startDt = parseDate(start);
    const endDt = parseDate(end);
    if (!startDt || !endDt || start > end) {
        return inlineEmpty('Calendar dates are unavailable for this selection.', 'calendar3');
    }

    const byDate = new Map();
    let maxQty = 0;
    asArray(calendar).forEach((row) => {
        if (!row || typeof row !== 'object') { return; }
        const date = String(row.d ?? '').slice(0, 10);
        if (!parseDate(date)) { return; }
        const qty = toNumber(row.requested_qty);
        const count = toNumber(row.request_count);
        const prev = byDate.get(date) || { qty: 0, count: 0 };
        byDate.set(date, { qty: prev.qty + qty, count: prev.count + count });
        maxQty = Math.max(maxQty, prev.qty + qty);
    });

    const startOffset = (startDt.getUTCDay() + 6) % 7; // Monday = 0
    const endOffset = (endDt.getUTCDay() + 6) % 7;
    const gridStart = addDays(start, -startOffset);
    const gridEnd = addDays(end, 6 - endOffset);

    const levelFor = (qty) => {
        if (qty <= 0 || maxQty <= 0) { return 0; }
        const share = qty / maxQty;
        if (share <= 0.25) { return 1; }
        if (share <= 0.5) { return 2; }
        if (share <= 0.75) { return 3; }
        return 4;
    };

    const weeks = [];
    const monthGroups = [];
    for (let weekStart = gridStart; weekStart <= gridEnd; weekStart = addDays(weekStart, 7)) {
        const cells = [];
        for (let i = 0; i < 7; i++) {
            const date = addDays(weekStart, i);
            const inRange = date >= start && date <= end;
            if (!inRange) {
                cells.push(h('span', { class: 'ana-heatmap__cell is-pad', 'aria-hidden': 'true' }));
                continue;
            }
            const entry = byDate.get(date) || { qty: 0, count: 0 };
            const label = `${fmtDate(date)}: ${fmtNum(entry.qty)} requested unit(s) across ${fmtNum(entry.count)} request(s)`;
            cells.push(h('span', {
                class: 'ana-heatmap__cell',
                dataset: { level: String(levelFor(entry.qty)) },
                title: label,
                'aria-hidden': 'true',
            }));
        }
        weeks.push(h('div', { class: 'ana-heatmap__week' }, cells));

        const monday = parseDate(weekStart);
        const monthKey = `${monday.getUTCFullYear()}-${monday.getUTCMonth()}`;
        const monthLabel = monday.toLocaleDateString('en-PH', { month: 'short', timeZone: 'UTC' });
        const last = monthGroups[monthGroups.length - 1];
        if (last && last.key === monthKey) {
            last.weeks += 1;
        } else {
            monthGroups.push({ key: monthKey, label: monthLabel, weeks: 1 });
        }
    }

    const monthsRow = h('div', {
        class: 'ana-heatmap__months',
        'aria-hidden': 'true',
        style: `grid-template-columns:repeat(${weeks.length},12px)`,
    }, monthGroups.map((g) => h('span', { style: `grid-column:span ${g.weeks}`, text: g.label })));
    const dowLabels = h('div', { class: 'ana-heatmap__dow', 'aria-hidden': 'true' },
        ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].map((t) => h('span', { text: t })));
    const grid = h('div', {
        class: 'ana-heatmap__body',
        role: 'img',
        'aria-label': `Request activity heatmap from ${fmtDate(start)} to ${fmtDate(end)}. ${maxQty > 0 ? `Peak day: ${fmtNum(maxQty)} requested unit(s).` : 'No requests recorded.'}`,
    },
        dowLabels,
        h('div', { class: 'ana-heatmap__weeks', 'aria-hidden': 'true' }, weeks));
    const scroll = h('div', { class: 'ana-heatmap__scroll' },
        h('div', { class: 'ana-heatmap__inner' }, monthsRow, grid));
    const scale = h('span', { class: 'ana-heatmap__scale', 'aria-hidden': 'true' },
        h('span', { text: 'Less' }),
        [0, 1, 2, 3, 4].map((level) => h('i', { dataset: { level: String(level) } })),
        h('span', { text: 'More' }));
    const foot = h('div', { class: 'ana-heatmap__foot' },
        h('span', { text: maxQty > 0 ? `Peak day: ${fmtNum(maxQty)} requested unit(s)` : 'No requests recorded in this range.' }),
        scale);

    return [scroll, foot];
}

export function render(data, { registry }) {
    const demandData = asObject(data);
    const product = demandData.product && typeof demandData.product === 'object' ? demandData.product : null;
    const summary = asObject(demandData.summary);
    const range = asObject(demandData.range);
    const root = h('div', { class: 'ana-stack' });

    if (!product) {
        root.append(panelCard({
            title: 'Demand Forecasting',
            icon: 'graph-up-arrow',
            sub: 'Projected product demand from completed issuance history.',
        }, inlineEmpty(summary.message || 'Choose a product under Advanced filters to view its demand forecast.', 'box-seam')));
        return root;
    }

    const unit = String(product.unit || 'units');
    const horizon = toNumber(summary.horizonDays, 30);
    const method = String(summary.method || '');
    const insufficient = Boolean(summary.insufficient);
    const series = asArray(demandData.series).filter((r) => r && typeof r === 'object');
    const forecast = asArray(demandData.forecast).filter((r) => r && typeof r === 'object');

    const header = h('section', { class: 'panel ana-card' },
        h('div', { class: 'ana-product-head' },
            h('div', {},
                h('p', { class: 'ana-eyebrow' }, icon('graph-up-arrow'), h('span', { text: 'Demand forecast' })),
                h('h3', { class: 'ana-product-head__name', text: String(product.name || 'Selected product') }),
                h('p', { class: 'ana-product-head__meta', text: [product.category_name, product.id, `unit: ${unit}`].filter(Boolean).join(' \u00B7 ') })),
            h('div', { class: 'ana-chips' },
                h('span', { class: 'ana-chip-btn is-active' }, icon('calendar-week'), h('span', { text: `Next ${fmtNum(horizon)} days` })),
                h('span', { class: 'ana-chip-btn' }, icon('stars'), h('span', { text: methodLabel(method) })),
                insufficient
                    ? h('span', { class: 'ana-chip-btn', style: 'color:var(--warning);border-color:var(--warning);' }, icon('exclamation-triangle'), h('span', { text: 'Limited history' }))
                    : h('span', { class: 'ana-chip-btn' }, icon('check2-circle'), h('span', { text: 'History available' })))));

    const kpis = h('div', { class: 'ana-kpis' },
        kpiTile({
            label: 'Total issued demand', value: toNumber(summary.totalDemand), unit,
            icon: 'activity', sub: `${fmtNum(summary.dataPoints)} day(s) in range`,
        }),
        kpiTile({
            label: 'Avg daily demand', value: toNumber(summary.averageDailyDemand), digits: 2, unit,
            icon: 'speedometer2', sub: 'Across all calendar days in range',
        }),
        kpiTile({
            label: 'Active demand days', value: toNumber(summary.activeDays), unit: 'days',
            icon: 'calendar3', sub: 'Days with completed issuances',
        }),
        kpiTile({
            label: 'Peak demand day',
            value: summary.peakDate ? fmtDate(summary.peakDate, 'short') : '\u2014',
            icon: 'lightning-charge',
            sub: summary.peakQty ? `${fmtNum(summary.peakQty)} ${unit} issued` : 'No issued demand recorded',
        }),
        kpiTile({
            label: 'Forecast horizon', value: `${fmtNum(horizon)} days`,
            icon: 'calendar-week', sub: `${fmtNum(forecast.length)} projected day(s)`,
        }),
        kpiTile({
            label: 'Forecast model', value: shortMethod(method),
            icon: 'stars', sub: summary.dataPoints ? `${fmtNum(summary.dataPoints)} historical data point(s)` : 'No model history',
        }));

    root.append(header, kpis);
    if (insufficient) {
        root.append(notice('warning', 'Sparse or missing history.',
            'The model has limited completed-issuance history for this product and range. Treat the projection as a baseline estimate and check manual stock levels before committing purchases.'));
    }

    const chartData = [
        ['Date', 'Actual', 'Forecast',
            { id: 'lower', label: 'Lower bound', type: 'number', role: 'interval' },
            { id: 'upper', label: 'Upper bound', type: 'number', role: 'interval' }],
        ...series.map((r) => [fmtDate(r.date, 'short'), toNumber(r.actual), null, null, null]),
        ...forecast.map((r) => [fmtDate(r.date, 'short'), null, toNumber(r.forecast), toNumber(r.lower), toNumber(r.upper)]),
    ];
    const forecastCard = chartBlock(registry, {
        title: 'Actual vs predicted demand',
        icon: 'graph-up-arrow',
        sub: `Solid line = completed daily issuance. Dashed line = projected demand for the next ${fmtNum(horizon)} day(s).`,
        meta: `Method: ${shortMethod(method)}`,
        type: 'line',
        data: chartData,
        height: 'lg',
        options: (theme) => ({
            legend: { position: 'none' },
            series: {
                0: { color: theme.primary, lineWidth: 2.75, pointSize: 0 },
                1: { color: theme.green, lineWidth: 2.5, lineDashStyle: [7, 4], pointSize: 0 },
            },
            intervals: { style: 'area', fillOpacity: 0.13 },
            chartArea: { left: 52, right: 18, top: 18, bottom: 38 },
            vAxis: { minValue: 0, format: 'short' },
            colors: [theme.primary, theme.green],
        }),
        legend: [
            { label: 'Actual issued quantity', kind: 'line' },
            { label: 'Predicted demand', kind: 'dashed' },
            { label: 'Uncertainty range (forecast lower\u2013upper bounds)', kind: 'band' },
        ],
        notes: [
            'Actual demand counts completed issuances only; pending or cancelled requests are excluded.',
            'The shaded band is based on rolling backtest error (MAD) and widens the further ahead the forecast projects.',
        ],
        emptyTitle: 'Insufficient history to chart demand',
        emptyText: 'No completed issuance or forecast points exist for this product and date range.',
    });

    const monthlyRows = asArray(demandData.monthly);
    const monthlyData = monthlyRows.length
        ? [['Month', 'Issued qty'], ...monthlyRows.map((r) => [fmtMonthShort(String(r.ym || '')), toNumber(r.qty)])]
        : [['Month', 'Issued qty']];
    const monthlyCard = chartBlock(registry, {
        title: 'Monthly issued demand',
        icon: 'bar-chart',
        sub: 'Completed issuance quantity grouped by month in the selected period.',
        type: 'line',
        chartTypes: ['line', 'column'],
        chartKey: 'demand.monthly',
        data: monthlyData,
        height: 'sm',
        options: (theme, width, chartType) => ({
            legend: { position: 'none' },
            areaFill: chartType === 'line',
            colors: [theme.primary],
            hAxis: { textStyle: { fontSize: 10 } },
            vAxis: { format: 'short' },
        }),
        emptyTitle: 'No monthly demand recorded',
        emptyText: 'No completed issuances were recorded for this product in the selected period.',
    });

    const weekdayRows = asArray(demandData.weekday);
    const hasWeekdayDemand = weekdayRows.some((r) => toNumber(r.avgPerActiveDay) > 0);
    const weekdayData = hasWeekdayDemand
        ? [['Weekday', 'Avg qty per active day'], ...weekdayRows.map((r) => [String(r.day || 'Unknown'), toNumber(r.avgPerActiveDay)])]
        : [['Weekday', 'Avg qty per active day']];
    const weekdayCard = chartBlock(registry, {
        title: 'Day-of-week demand pattern',
        icon: 'calendar2-week',
        sub: 'Average issued quantity per active weekday (Mon\u2013Sun).',
        type: 'column',
        chartTypes: ['column', 'line'],
        chartKey: 'demand.weekday',
        data: weekdayData,
        height: 'sm',
        options: (theme, width, chartType) => ({
            legend: { position: 'none' },
            areaFill: chartType === 'line',
            colors: [theme.primary],
            hAxis: { textStyle: { fontSize: 10 } },
            vAxis: { format: 'short' },
        }),
        emptyTitle: 'No weekday pattern yet',
        emptyText: 'Completed issuances are needed to compute average demand by weekday.',
    });

    const calendar = calendarHeatmap(range, demandData.calendar);
    const heatmapBody = Array.isArray(calendar)
        ? calendar
        : [calendar];
    const heatmapCard = panelCard({
        title: 'Request activity calendar',
        icon: 'calendar3',
        sub: 'Daily requested quantity from non-cancelled supply requests (not completed issuances).',
        meta: range.start && range.end ? `${fmtDate(range.start, 'short')} \u2013 ${fmtDate(range.end, 'short')}` : null,
    }, ...heatmapBody, h('p', { class: 'ana-muted', text: 'Request demand is shown separately from the completed-issuance history used by the forecast model.' }));

    const reliabilityRows = [
        ['Forecast model', methodLabel(method)],
        ['Horizon', `${fmtNum(horizon)} day(s)`],
        ['History range', range.start && range.end ? `${fmtDate(range.start)} \u2013 ${fmtDate(range.end)}` : '\u2014'],
        ['Data points', `${fmtNum(summary.dataPoints)} day(s)`],
        ['Active demand days', `${fmtNum(summary.activeDays)} day(s)`],
        ['Average daily demand', `${fmtNum(summary.averageDailyDemand, 2)} ${unit}/day`],
        ['Peak day', summary.peakDate ? `${fmtDate(summary.peakDate)} (${fmtNum(summary.peakQty)} ${unit})` : 'No recorded demand'],
        ['History sufficiency', insufficient ? 'Limited \u2013 review before purchasing' : 'Adequate for baseline model'],
    ];
    const kvTable = h('table', { class: 'table table-itams ana-table ana-kv-table' },
        h('tbody', {}, reliabilityRows.map(([label, value]) => h('tr', {},
            h('th', { scope: 'row', text: label }),
            h('td', { text: value })))));
    const reliabilityCard = panelCard({
        title: 'Forecast method & reliability',
        icon: 'clipboard-data',
        sub: 'How the projection was selected and how much history it used.',
    },
    h('div', { class: 'ana-table-wrap' }, kvTable),
    notice(insufficient ? 'warning' : 'info', insufficient ? 'Review before acting.' : 'Uncertainty method.',
        insufficient
            ? 'With limited history, the projection falls back to a simple baseline. Confirm stock and reorder settings before making commitments.'
            : 'The uncertainty band comes from rolling backtest error (MAD), multiplied by 1.25 and the square root of days ahead.'));

    root.append(h('div', { class: 'ana-forecast-layout' },
        h('div', { class: 'ana-main-col' },
            forecastCard,
            h('div', { class: 'ana-pair' }, monthlyCard, weekdayCard)),
        h('div', { class: 'ana-side-col' }, heatmapCard, reliabilityCard)));

    return root;
}
