import { nextId } from '../../../../core/dom.js';
import {
    h, asArray, asObject, toNumber, fmtNum, fmtPct, fmtDate, icon,
    panelCard, movementPerformance, rankingList, chartBlock, chartFigure,
    inlineEmpty, bindDisclosure, foldTop,
} from '../analyticsUi.js';
import { getAnalyticsInventory, getAnalyticsDemand } from '../../../../services/analyticsService.js';

export async function load(params) {
    return asObject(await getAnalyticsInventory(params));
}

function distRow(label, value, base, fillClass = '') {
    const pct = base > 0 ? Math.min(100, (value / base) * 100) : 0;
    const width = value > 0 ? Math.max(2, pct) : 0;
    return h('div', { class: 'ana-dist__row' },
        h('span', { class: 'ana-dist__label', text: label }),
        h('div', { class: 'ana-dist__track', 'aria-hidden': 'true' },
            h('span', { class: 'ana-dist__fill ' + fillClass, style: `width:${width.toFixed(1)}%` })),
        h('span', { class: 'ana-dist__num', text: fmtNum(value) }));
}

function detailCell(label, value) {
    return h('div', { class: 'ana-detail-cell' },
        h('p', { class: 'ana-detail-cell__label', text: label }),
        h('p', { class: 'ana-detail-cell__value', text: value }));
}

function comparisonCard(registry, inv) {
    const rows = asArray(inv.departmentConsumption)
        .map((r) => ({ label: r.department_name || 'Unassigned', value: toNumber(r.issued_qty) }))
        .filter((r) => r.value > 0);
    const folded = foldTop(rows, 8, 'Other departments');
    const data = [
        ['Department', 'Issued qty'],
        ...folded.map((r) => [r.label, r.value]),
    ];
    return chartBlock(registry, {
        title: 'Department consumption comparison',
        icon: 'bar-chart',
        sub: 'Completed issuance quantity by requesting department.',
        type: 'bar',
        chartTypes: ['bar', 'column'],
        chartKey: 'inventory.department-comparison',
        data,
        height: 'sm',
        options: (theme) => ({
            legend: { position: 'none' },
            colors: [theme.primary],
            vAxis: { textStyle: { fontSize: 10 } },
            hAxis: { textStyle: { fontSize: 10 }, format: 'short' },
        }),
        emptyTitle: 'No department consumption recorded',
        emptyText: 'Completed issuances in the selected period have no department totals yet.',
        notes: ['Top 7 departments are charted individually and the remainder are grouped as Other. The export contains every department.'],
    });
}

function productDetailCard(registry, inv, { params, registerRedraw }) {
    const rows = asArray(inv.topRequested);
    const list = h('div', { class: 'ana-expand' });
    if (!rows.length) {
        list.append(inlineEmpty('No product requests were recorded in the selected period.', 'clipboard-data'));
        return panelCard({
            title: 'Product request detail',
            icon: 'clipboard-data',
            sub: 'Expand a product to see its request distribution and daily issued demand history.',
        }, list);
    }

    rows.forEach((row, index) => {
        const panelId = nextId('ana-product-detail');
        const requested = toNumber(row.requested_qty);
        const approved = toNumber(row.approved_qty);
        const other = Math.max(0, requested - approved);
        const rate = requested > 0 ? (approved / requested) * 100 : 0;

        const panel = h('div', { class: 'ana-expand__panel', id: panelId, hidden: true });
        panel.append(
            h('div', { class: 'ana-dist', role: 'group', 'aria-label': `Request distribution for ${row.name || 'product'}` },
                distRow('Requested qty', requested, Math.max(1, requested), ''),
                distRow('Approved qty', approved, Math.max(1, requested), 'ana-dist__fill--green'),
                distRow('Other / not approved', other, Math.max(1, requested), 'ana-dist__fill--yellow')),
            h('div', { class: 'ana-detail-grid' },
                detailCell('Requests', fmtNum(toNumber(row.request_count))),
                detailCell('Fulfillment rate', fmtPct(rate)),
                detailCell('Requested units', fmtNum(requested)),
                detailCell('Approved units', fmtNum(approved))));

        const trendMeta = h('p', { class: 'ana-detail-trend__meta', text: 'Loading selected period\u2026' });
        const trendBody = h('div', {},
            h('p', { class: 'ana-muted', text: 'Loading daily issued demand\u2026' }));
        panel.append(h('div', { class: 'ana-detail-trend' },
            h('div', { class: 'ana-detail-trend__head' },
                h('p', { class: 'ana-detail-trend__title', text: 'Daily issued demand' }),
                trendMeta),
            trendBody));

        const toggle = h('button', {
            type: 'button',
            class: 'ana-expand__toggle',
            'aria-expanded': 'false',
            'aria-controls': panelId,
        },
        h('span', { class: 'ana-expand__rank', 'aria-hidden': 'true', text: String(index + 1) }),
        h('span', { class: 'ana-expand__main' },
            h('span', { class: 'ana-expand__name', text: row.name || 'Unknown product' }),
            h('span', { class: 'ana-expand__meta', text: `${row.category_name || 'Uncategorized'} \u00B7 ${fmtNum(toNumber(row.request_count))} request(s)` })),
        h('span', { class: 'ana-expand__side' },
            h('span', { class: 'ana-expand__value', text: `${fmtNum(requested)} requested` }),
            h('span', { class: 'ana-expand__sub', text: `${fmtNum(approved)} approved` })),
        icon('chevron-down', 'ana-expand__chevron'));

        const productId = String(row.id ?? '');
        bindDisclosure(toggle, panel, async () => {
            if (!productId) {
                trendMeta.textContent = 'Unavailable';
                trendBody.replaceChildren(inlineEmpty('This product has no identifier for history lookup.', 'exclamation-triangle'));
                return;
            }
            try {
                const raw = await getAnalyticsDemand({ ...params, product_id: productId });
                if (!panel.isConnected) { return; }
                const demand = asObject(raw);
                const range = asObject(demand.range);
                const series = asArray(demand.series).filter((r) => r && typeof r === 'object');
                trendMeta.textContent = range.start && range.end
                    ? `${fmtDate(range.start, 'short')} \u2013 ${fmtDate(range.end, 'short')}`
                    : 'Selected period';
                if (!series.length) {
                    trendBody.replaceChildren(inlineEmpty('No daily issuance history is available for this product in the selected period.', 'graph-up'));
                    return;
                }
                const data = [
                    ['Date', 'Issued qty'],
                    ...series.map((r) => [fmtDate(r.date, 'short'), toNumber(r.actual)]),
                ];
                const totalIssued = series.reduce((sum, r) => sum + toNumber(r.actual), 0);
                trendBody.replaceChildren(
                    chartFigure(registry, {
                        type: 'line',
                        data,
                        height: 'xs',
                        title: `Daily issued demand for ${row.name || 'product'}`,
                        options: () => ({
                            legend: { position: 'none' },
                            lineWidth: 2,
                            pointSize: 0,
                            hAxis: {
                                textStyle: { fontSize: 9 },
                                showTextEvery: Math.max(1, Math.ceil(series.length / 4)),
                            },
                            chartArea: { left: 38, right: 12, top: 10, bottom: 32 },
                        }),
                    }),
                    h('p', { class: 'ana-muted', text: `${fmtNum(totalIssued)} unit(s) issued across ${fmtNum(series.length)} day(s).` }));
                registerRedraw();
            } catch (err) {
                if (!panel.isConnected) { return; }
                trendMeta.textContent = 'History unavailable';
                trendBody.replaceChildren(inlineEmpty('Could not load daily demand history. ' + (err?.message || 'Please retry later.'), 'exclamation-triangle'));
            }
        });
        // A disclosure may be reopened after an async chart was drawn while collapsed.
        toggle.addEventListener('click', () => {
            if (toggle.getAttribute('aria-expanded') === 'true') { registerRedraw(); }
        });

        list.append(h('div', { class: 'ana-expand__item' }, toggle, panel));
    });

    return panelCard({
        title: 'Product request detail',
        icon: 'clipboard-data',
        sub: 'Expand a product to see its request distribution and daily issued demand history.',
        meta: `${rows.length} product${rows.length === 1 ? '' : 's'}`,
    }, list);
}

export function render(data, { registry, params, registerRedraw }) {
    const inv = asObject(data);
    const root = h('div', { class: 'ana-stack' });
    const scheduleRedraw = typeof registerRedraw === 'function'
        ? registerRedraw
        : () => requestAnimationFrame(() => registry?.redrawVisible?.());

    const movement = movementPerformance(registry, inv.movementTrend, {
        title: 'Stock movement performance',
        icon: 'bar-chart',
        sub: 'Recorded receipts, completed issuances and returns by month.',
    });

    const topRequested = asArray(inv.topRequested);
    const ranking = panelCard({
        title: 'Most requested products',
        icon: 'list-ul',
        sub: 'Ranked by requested quantity in the selected period.',
        meta: topRequested.length ? `Top ${Math.min(5, topRequested.length)}` : null,
    }, rankingList(topRequested, {
        valueKey: 'requested_qty',
        limit: 5,
        unit: 'units',
        secondary: (r) => `${r.category_name || 'Uncategorized'} \u00B7 ${fmtNum(toNumber(r.request_count))} request(s)`,
        emptyText: 'No product requests were recorded in the selected period.',
    }));

    const comparison = comparisonCard(registry, inv);
    const detail = productDetailCard(registry, inv, { params, registerRedraw: scheduleRedraw });

    root.append(h('div', { class: 'ana-layout' },
        h('div', { class: 'ana-main-col' },
            movement,
            h('div', { class: 'ana-pair' }, ranking, comparison)),
        h('div', { class: 'ana-side-col' }, detail)));

    // Role-specific extras
    const canFinance = inv.canFinance === true;
    if (canFinance) {
        const valueByCategory = asArray(inv.valueByCategory).map((r) => ({
            label: String(r.category_name || 'Unknown'),
            value: toNumber(r.total_value),
            count: toNumber(r.asset_count),
        })).filter((r) => r.value > 0 || r.count > 0);
        if (valueByCategory.length) {
            const catData = [['Category', 'Acquisition value (PHP)'], ...valueByCategory.map((r) => [r.label, r.value])];
            const valueCard = chartBlock(registry, {
                title: 'Inventory value by category',
                icon: 'cash-stack',
                sub: 'Recorded acquisition value of active assets by category (admin only).',
                type: 'bar',
                chartTypes: ['bar', 'column', 'pie'],
                chartKey: 'inventory.value-by-category',
                data: catData,
                height: 'sm',
                formats: [{ col: 1, pattern: '₱#,##0.00' }],
                options: (theme) => ({ legend: { position: 'none' }, colors: [theme.primary], hAxis: { format: '₱#,##0' } }),
                emptyTitle: 'No asset value data',
                emptyText: 'No active assets with recorded values were found.',
            });
            root.append(valueCard);
        }
        const acq = asArray(inv.acquisitionTrend);
        if (acq.length) {
            const acqData = [['Month', 'Acquisition value (PHP)'], ...acq.map((r) => [String(r.ym || '').slice(0,7), toNumber(r.acquisition_cost)])];
            root.append(chartBlock(registry, {
                title: 'Asset acquisition trends',
                icon: 'graph-up',
                sub: 'Recorded asset acquisition cost by purchase month.',
                type: 'line',
                chartTypes: ['line', 'column'],
                chartKey: 'inventory.acquisition-trend',
                data: acqData,
                height: 'sm',
                formats: [{ col: 1, pattern: '₱#,##0.00' }],
                options: (theme) => ({ legend: { position: 'none' }, colors: [theme.primary], vAxis: { format: '₱#,##0' } }),
                emptyTitle: 'No acquisition trend data',
                emptyText: 'No asset purchase dates/costs were recorded in the selected period.',
            }));
        }
    } else {
        const condition = asArray(inv.conditionBreakdown).filter((r) => toNumber(r.value) > 0);
        const assigned = asArray(inv.assignedUnassigned).filter((r) => toNumber(r.value) > 0);
        if (condition.length) {
            const condData = [['Condition', 'Assets'], ...condition.map((r) => [String(r.label || 'Unknown'), toNumber(r.value)])];
            root.append(chartBlock(registry, {
                title: 'Asset condition breakdown',
                icon: 'heart-pulse',
                sub: 'Current condition of active (non-retired/lost) assets.',
                type: 'column',
                chartTypes: ['column', 'bar', 'pie'],
                chartKey: 'inventory.condition-breakdown',
                data: condData,
                height: 'sm',
                options: (theme) => ({ legend: { position: 'none' }, colors: [theme.green] }),
                emptyTitle: 'No condition data',
                emptyText: 'No active assets found.',
            }));
        }
        if (assigned.length) {
            const aData = [['Status', 'Assets'], ...assigned.map((r) => [String(r.label || 'Unknown'), toNumber(r.value)])];
            root.append(chartBlock(registry, {
                title: 'Assigned vs unassigned equipment',
                icon: 'people',
                sub: 'Current assignment state of active assets.',
                type: 'pie',
                chartTypes: ['pie', 'column', 'bar'],
                chartKey: 'inventory.assigned-unassigned',
                data: aData,
                height: 'sm',
                options: () => ({ pieHole: 0.5, legend: { position: 'bottom', alignment: 'center' } }),
                emptyTitle: 'No assignment data',
                emptyText: 'No active assets found.',
            }));
        }
    }

    return root;
}
