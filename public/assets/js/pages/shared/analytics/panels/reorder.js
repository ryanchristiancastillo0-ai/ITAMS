import { nextId } from '../../../../core/dom.js';
import { badge } from '../../../../core/ui.js';
import {
    h, asArray, asObject, toNumber, fmtNum, fmtMoney, fmtDate,
    RISK_ORDER, riskTone, panelCard, kpiTile, notice, inlineEmpty, icon,
} from '../analyticsUi.js';
import { getAnalyticsReorder } from '../../../../services/analyticsService.js';

export async function load(params) {
    return asObject(await getAnalyticsReorder(params));
}

function riskRows(rows, risk) {
    return risk === 'All' ? rows : rows.filter((r) => String(r.risk || '') === risk);
}

function detailGrid(entries) {
    return h('div', { class: 'ana-rowdetail__grid' }, entries.map(([label, value]) => h('div', {},
        h('span', { class: 'ana-rowdetail__label', text: label }),
        h('span', { class: 'ana-rowdetail__value', text: value }))));
}

function buildTbody(rows, columnsCount, horizonDays, showCost = true) {
    if (!rows.length) {
        return h('tbody', {}, h('tr', {}, h('td', { colspan: String(columnsCount) },
            inlineEmpty('No products match this risk filter for the selected date range.', 'funnel'))));
    }
    const body = h('tbody');
    rows.forEach((row) => {
        const detailId = nextId('ana-reorder-detail');
        const unit = String(row.unit || 'units');
        const daysLeft = row.daysRemaining === null || row.daysRemaining === undefined ? '\u2014' : fmtNum(toNumber(row.daysRemaining), 1);
        const risk = String(row.risk || 'Unknown');

        const toggle = h('button', {
            type: 'button',
            class: 'ana-table-rowbtn',
            'aria-expanded': 'false',
            'aria-controls': detailId,
        }, h('span', { text: String(row.productName || 'Unknown product') }), icon('chevron-down'));

        const tr = h('tr', {},
            h('td', {},
                toggle,
                h('span', { class: 'ana-cell-sub', text: `${row.categoryName || 'Uncategorized'} \u00B7 ${unit}` })),
            h('td', { class: 'ana-num ana-cell-main', text: fmtNum(toNumber(row.currentStock)) }),
            h('td', { class: 'ana-num', text: fmtNum(toNumber(row.avgDailyDemand), 2) }),
            h('td', { class: 'ana-num', text: fmtNum(toNumber(row.forecastDemand), 1) }),
            h('td', { class: 'ana-num', text: daysLeft }),
            h('td', { class: 'ana-num', text: fmtNum(toNumber(row.reorderPoint)) }),
            h('td', { class: 'ana-num ana-cell-main', text: fmtNum(toNumber(row.suggestedQty)) }),
            ...(showCost ? [h('td', { class: 'ana-num', text: row.estimatedCost === null ? '—' : fmtMoney(row.estimatedCost) })] : []),
            h('td', {}, badge(risk, riskTone(risk))));

        const detail = h('tr', { class: 'ana-rowdetail', id: detailId, hidden: true },
            h('td', { colspan: String(columnsCount) },
                h('p', { class: 'ana-rowdetail__note', text: String(row.explanation || row.action || '') }),
                detailGrid([
                    ['Recommended action', String(row.action || '\u2014')],
                    ['Recommended order date', row.recommendedOrderDate ? fmtDate(String(row.recommendedOrderDate).slice(0, 10)) : 'Not projected'],
                    ['Projected stockout date', row.projectedStockoutDate ? fmtDate(String(row.projectedStockoutDate).slice(0, 10)) : 'Not projected'],
                    ['Historical issued', `${fmtNum(toNumber(row.historicalIssued))} ${unit}`],
                    ['Lead time (default)', `${fmtNum(toNumber(row.leadTimeDays))} day(s)`],
                    ['Safety stock', `${fmtNum(toNumber(row.safetyStock))} ${unit}`],
                    ['Forecast horizon', `${fmtNum(horizonDays)} day(s)`],
                    ['Avg daily demand', `${fmtNum(toNumber(row.avgDailyDemand), 2)} ${unit}/day`],
                    ...(showCost ? [['Estimated cost', row.estimatedCost === null ? '—' : fmtMoney(row.estimatedCost)]] : []),
                ])));

        toggle.addEventListener('click', () => {
            const open = toggle.getAttribute('aria-expanded') !== 'true';
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            detail.hidden = !open;
        });

        body.append(tr, detail);
    });
    return body;
}

export function render(data, { registerRedraw }) {
    const reorder = asObject(data);
    const rows = asArray(reorder.rows).filter((r) => r && typeof r === 'object');
    const summary = asObject(reorder.summary);
    const horizonDays = toNumber(summary.horizonDays, 30);
    const root = h('div', { class: 'ana-stack' });
    const canFinance = reorder.canFinance === true || rows.some((r) => r.estimatedCost !== null && r.estimatedCost !== undefined);

    const needsAction = rows.filter((r) => ['Critical', 'Reorder Now', 'Reorder Soon'].includes(String(r.risk || '')));
    const critical = rows.filter((r) => String(r.risk || '') === 'Critical');
    const now = rows.filter((r) => String(r.risk || '') === 'Reorder Now');
    const actionCost = needsAction.reduce((sum, r) => sum + toNumber(r.estimatedCost), 0);

    root.append(h('div', { class: 'ana-kpis' },
        kpiTile({
            label: 'Products needing action', value: needsAction.length, unit: 'products',
            icon: 'exclamation-triangle', sub: 'Critical, Reorder Now or Reorder Soon',
        }),
        kpiTile({
            label: 'Critical stockouts', value: critical.length, unit: 'products',
            icon: 'box-arrow-in-down', sub: 'No stock on hand',
        }),
        kpiTile({
            label: 'Reorder now', value: now.length, unit: 'products',
            icon: 'lightning-charge', sub: 'Projected to run out within 7 days',
        }),
        ...(canFinance ? [kpiTile({
            label: 'Estimated order value', value: actionCost, money: true,
            icon: 'cash-stack', sub: 'Suggested quantity cost for action rows',
        })] : [])));

    if (summary.note) {
        root.append(notice('warning', 'Methodology note.', String(summary.note)));
    }

    if (!rows.length) {
        root.append(panelCard({
            title: 'Reorder recommendations',
            icon: 'arrow-repeat',
            sub: 'Calculated from completed issuance history and current on-hand balances.',
        }, inlineEmpty('No active quantity-tracked products are available for replenishment analysis.', 'boxes')));
        return root;
    }

    const risksPresent = RISK_ORDER.filter((risk) => rows.some((r) => String(r.risk || '') === risk));
    rows.forEach((r) => {
        const risk = String(r.risk || 'Unknown');
        if (!risksPresent.includes(risk)) { risksPresent.push(risk); }
    });
    const counts = new Map([['All', rows.length]]);
    risksPresent.forEach((risk) => counts.set(risk, rows.filter((r) => String(r.risk || '') === risk).length));

    const showCost = canFinance;
    const columnsCount = showCost ? 9 : 8;
    const thead = h('thead', {}, h('tr', {},
        h('th', { scope: 'col', text: 'Product' }),
        h('th', { scope: 'col', class: 'ana-num', text: 'Stock' }),
        h('th', { scope: 'col', class: 'ana-num', text: 'Avg daily' }),
        h('th', { scope: 'col', class: 'ana-num', text: 'Forecast' }),
        h('th', { scope: 'col', class: 'ana-num', text: 'Days left' }),
        h('th', { scope: 'col', class: 'ana-num', text: 'Reorder point' }),
        h('th', { scope: 'col', class: 'ana-num', text: 'Suggested qty' }),
        ...(showCost ? [h('th', { scope: 'col', class: 'ana-num', text: 'Est. cost' })] : []),
        h('th', { scope: 'col', text: 'Risk' })));
    let tbody = buildTbody(rows, columnsCount, horizonDays, showCost);
    const table = h('table', { class: 'table table-itams ana-table', 'aria-label': 'Reorder recommendations' }, thead, tbody);

    const countMeta = h('span', { class: 'ana-card__meta', text: `${rows.length} product(s)` });
    const chips = h('div', { class: 'ana-chips', role: 'group', 'aria-label': 'Filter reorder rows by risk' });
    const controls = [];
    [{ risk: 'All', label: 'All risks' }, ...risksPresent.map((risk) => ({ risk, label: risk }))].forEach(({ risk, label }) => {
        const btn = h('button', {
            type: 'button',
            class: 'ana-chip-btn' + (risk === 'All' ? ' is-active' : ''),
            'aria-pressed': risk === 'All' ? 'true' : 'false',
            dataset: { risk },
        }, h('span', { text: label }), h('span', { class: 'ana-chip-btn__count', text: fmtNum(counts.get(risk) || 0) }));
        btn.addEventListener('click', () => {
            controls.forEach((b) => {
                const on = b.dataset.risk === risk;
                b.classList.toggle('is-active', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            const filtered = riskRows(rows, risk);
            const nextBody = buildTbody(filtered, columnsCount, horizonDays, showCost);
            tbody.replaceWith(nextBody);
            tbody = nextBody;
            countMeta.textContent = `${filtered.length} of ${rows.length} product(s)`;
            if (typeof registerRedraw === 'function') { registerRedraw(); }
        });
        controls.push(btn);
        chips.append(btn);
    });

    const lead = toNumber(summary.leadTimeDaysDefault, 7);
    const safety = toNumber(summary.safetyDaysDefault, 3);
    const review = toNumber(summary.reviewDays, 7);
    const meta = `Horizon ${fmtNum(horizonDays)}d \u00B7 lead ${fmtNum(lead)}d \u00B7 safety ${fmtNum(safety)}d \u00B7 review ${fmtNum(review)}d`;

    root.append(panelCard({
        title: 'Reorder recommendations',
        icon: 'arrow-repeat',
        sub: 'Sorted by urgency. Expand a product for its explanation, dates and input assumptions.',
        tools: countMeta,
    },
    h('div', { class: 'ana-card__tools', style: 'justify-content:space-between;align-items:center;' },
        chips,
        h('span', { class: 'ana-card__meta', text: meta })),
    h('div', { class: 'ana-table-wrap' }, table),
    h('p', { class: 'ana-muted', text: 'Columns: stock on hand, average daily issued demand, forecast demand over the horizon, days of coverage remaining, reorder point, suggested order quantity, estimated cost and risk. Expand a row for the action and projected dates.' })));

    return root;
}
