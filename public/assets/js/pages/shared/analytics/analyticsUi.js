/*
 * Shared UI primitives for the Analytics workspaces.
 * Everything is built with the safe DOM helper (text nodes only, never injected HTML) and uses
 * the ITAMS design tokens/component classes plus the Analytics stylesheet.
 */
import { h } from '../../../core/dom.js';

export { h };

/* ---------- Defensive readers ---------- */
export const asArray = (v) => (Array.isArray(v) ? v : []);
export const asObject = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
export const toNumber = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
};

/* ---------- Numbers, money and dates ---------- */
export function fmtNum(value, digits = 0) {
    return toNumber(value).toLocaleString('en-PH', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
}

export function fmtMoney(value) {
    return '\u20B1' + toNumber(value).toLocaleString('en-PH', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

export function fmtCompact(value) {
    return toNumber(value).toLocaleString('en-PH', { notation: 'compact', maximumFractionDigits: 1 });
}

export function fmtPct(value, digits = 1) {
    return toNumber(value).toLocaleString('en-PH', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    }) + '%';
}

const UTC_DATE = /^\d{4}-\d{2}-\d{2}$/;
export function parseDate(iso) {
    if (typeof iso !== 'string' || !UTC_DATE.test(iso)) { return null; }
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return Number.isNaN(dt.getTime()) ? null : dt;
}

export function isoDate(date) {
    return date.toISOString().slice(0, 10);
}

export function todayIso() {
    const now = new Date();
    return isoDate(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

export function addDays(iso, days) {
    const dt = parseDate(iso);
    if (!dt) { return iso; }
    dt.setUTCDate(dt.getUTCDate() + days);
    return isoDate(dt);
}

export function fmtDate(iso, style = 'medium') {
    const dt = parseDate(iso);
    if (!dt) { return iso ? String(iso) : '\u2014'; }
    const opts = style === 'short'
        ? { month: 'short', day: 'numeric', timeZone: 'UTC' }
        : { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' };
    return dt.toLocaleDateString('en-PH', opts);
}

export function fmtMonthShort(ym) {
    if (typeof ym !== 'string' || ym === '') { return '\u2014'; }
    const dt = parseDate(ym.length >= 10 ? ym.slice(0, 10) : ym + '-01');
    if (!dt) { return ym; }
    return dt.toLocaleDateString('en-PH', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

export function fmtTimestamp(date = new Date()) {
    return date.toLocaleString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/* ---------- Domain labels ---------- */
export function methodLabel(method) {
    const map = {
        weighted_moving_average: 'Weighted moving average with trend',
        linear_trend: 'Linear trend projection',
        moving_average: 'Rolling moving average',
    };
    return map[method] || (method ? String(method).replace(/_/g, ' ') : 'Not available');
}

export const RISK_ORDER = ['Critical', 'Reorder Now', 'Reorder Soon', 'Insufficient Data', 'Sufficient', 'Overstocked'];
export function riskTone(risk) {
    return {
        Critical: 'danger',
        'Reorder Now': 'orange',
        'Reorder Soon': 'warning',
        'Insufficient Data': 'neutral',
        Sufficient: 'success',
        Overstocked: 'indigo',
    }[risk] || 'neutral';
}

/* ---------- Small building blocks ---------- */
export function icon(name, extraClass = '') {
    return h('i', { class: 'bi bi-' + name + (extraClass ? ' ' + extraClass : ''), 'aria-hidden': 'true' });
}

export function panelCard({ title, icon: glyph, sub, meta, tools, className = '' }, ...children) {
    const hasHead = title || sub || tools || meta;
    const head = hasHead ? h('div', { class: 'ana-card__head' },
        h('div', { class: 'ana-card__heading' },
            title ? h('h3', { class: 'ana-card__title' }, glyph ? icon(glyph) : null, h('span', { text: title })) : null,
            sub ? h('p', { class: 'ana-card__sub', text: sub }) : null),
        (meta || tools) ? h('div', { class: 'ana-card__tools' },
            meta ? h('span', { class: 'ana-card__meta', text: meta }) : null,
            tools || null) : null) : null;
    return h('section', { class: 'panel ana-card' + (className ? ' ' + className : '') }, head, ...children);
}

export function kpiTile({ label, value, unit = '', icon: glyph = 'activity', sub = '', money = false, digits = 0 }) {
    let display;
    if (value && value.nodeType) { display = value; }
    else if (money) { display = fmtMoney(value); }
    else if (typeof value === 'number') { display = fmtNum(value, digits); }
    else { display = value === null || value === undefined || value === '' ? '\u2014' : String(value); }
    return h('div', { class: 'panel ana-kpi' },
        h('p', { class: 'ana-kpi__label' }, glyph ? icon(glyph) : null, h('span', { text: label })),
        h('p', { class: 'ana-kpi__value' }, display, unit ? h('span', { class: 'ana-kpi__unit', text: unit }) : null),
        sub ? h('p', { class: 'ana-kpi__sub', text: sub }) : null);
}

export function deltaNode(kpi, { positiveIsGood } = {}) {
    const change = kpi?.change;
    const previous = kpi?.previous;
    if (change === null || change === undefined) {
        const text = previous === null || previous === undefined
            ? 'Current snapshot (no prior comparison)'
            : 'New activity vs a zero prior baseline';
        return h('span', { class: 'ana-delta ana-delta--flat' }, icon('dash'), h('span', { text }));
    }
    const value = toNumber(change);
    const dir = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
    let tone = dir;
    let better = positiveIsGood;
    if (typeof better !== 'boolean') {
        if (kpi?.betterWhen === 'bad_up') { better = false; }
        else if (kpi?.betterWhen === 'up_is_good') { better = true; }
    }
    if (typeof better === 'boolean' && dir !== 'flat') {
        tone = (value > 0) === better ? 'good' : 'bad';
    }
    return h('span', { class: 'ana-delta ana-delta--' + tone },
        icon(dir === 'up' ? 'arrow-up-right' : dir === 'down' ? 'arrow-down-right' : 'dash'),
        h('span', { text: `${value > 0 ? '+' : ''}${fmtNum(value, 1)}% vs previous period` }));
}

export function statCell(label, value, sub = '', { active = false, stat = '' } = {}) {
    return h('div', {
        class: 'ana-stat' + (active ? ' is-active' : ''),
        dataset: stat ? { stat } : undefined,
    },
    h('p', { class: 'ana-stat__label', text: label }),
    h('p', { class: 'ana-stat__value', text: value }),
    sub ? h('p', { class: 'ana-stat__sub', text: sub }) : null);
}

export function notice(tone, title, text, glyph) {
    const map = { danger: 'exclamation-triangle', warning: 'exclamation-triangle', success: 'check2-circle', info: 'info-circle', neutral: 'info-circle' };
    return h('div', { class: 'ana-notice ana-notice--' + tone, role: 'note' },
        icon(glyph || map[tone] || 'info-circle'),
        h('div', {}, title ? h('strong', { text: title + (text ? ' ' : '') }) : null, text ? h('span', { text }) : null));
}

export function inlineEmpty(text, glyph = 'inbox') {
    return h('div', { class: 'ana-inline-empty' }, icon(glyph), h('span', { text }));
}

export function chartEmpty(title = 'No data for this selection', text = 'Try a wider date range or a different filter.', glyph = 'bar-chart') {
    return h('div', { class: 'ana-chart-empty' },
        icon(glyph),
        h('strong', { text: title }),
        h('span', { text }));
}

export function legendList(items) {
    return h('ul', { class: 'ana-legend' }, asArray(items).map((it) => h('li', {},
        h('span', { class: 'ana-legend__mark' + (it.kind ? ' ana-legend__mark--' + it.kind : ''), 'aria-hidden': 'true' }),
        h('span', { text: it.label }))));
}

export function disclosureButton(controlsId, label, { expanded = false, extraClass = '' } = {}) {
    return h('button', {
        type: 'button',
        class: 'ana-table-rowbtn' + (extraClass ? ' ' + extraClass : ''),
        'aria-expanded': expanded ? 'true' : 'false',
        'aria-controls': controlsId,
    }, h('span', { text: label }), icon('chevron-down'));
}

/** Wires a disclosure toggle. `onFirstOpen` runs once, after the controlled panel becomes visible. */
export function bindDisclosure(toggle, panel, onFirstOpen) {
    let loaded = false;
    toggle.addEventListener('click', () => {
        const open = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        panel.hidden = !open;
        if (open && !loaded) {
            loaded = true;
            if (typeof onFirstOpen === 'function') { onFirstOpen(); }
        }
    });
}

export function cellValue(value) {
    if (value === null || value === undefined || value === '') { return '\u2014'; }
    if (typeof value === 'number') { return fmtNum(value, Number.isInteger(value) ? 0 : 2); }
    return String(value);
}

/* ---------- Tables ---------- */
export function simpleTable(columns, rows, { emptyText = 'No records for the selected filters.', tableLabel = '' } = {}) {
    const cols = asArray(columns);
    const body = h('tbody');
    asArray(rows).forEach((row, index) => {
        const tr = h('tr');
        cols.forEach((col) => {
            const alignClass = col.align === 'right' ? 'ana-num' : '';
            const td = h('td', { class: [alignClass, col.className || ''].filter(Boolean).join(' ') });
            const content = typeof col.render === 'function' ? col.render(row, index) : cellValue(row?.[col.key]);
            td.append(content && content.nodeType ? content : document.createTextNode(String(content)));
            tr.append(td);
        });
        body.append(tr);
    });
    if (!asArray(rows).length) {
        body.append(h('tr', {}, h('td', { colspan: String(Math.max(1, cols.length)), class: 'ana-muted' }, emptyText)));
    }
    const table = h('table', { class: 'table table-itams ana-table', 'aria-label': tableLabel || undefined },
        h('thead', {}, h('tr', {}, cols.map((col) => h('th', {
            scope: 'col',
            class: [col.align === 'right' ? 'ana-num' : '', col.headerClass || ''].filter(Boolean).join(' ') || undefined,
        }, col.label)))),
        body);
    return h('div', { class: 'ana-table-wrap' }, table);
}

/* ---------- Chart type switcher (line / bar / combo) ---------- */
const CHART_TYPE_META = {
    line: { label: 'Line', title: 'Line chart', icon: 'graph-up' },
    area: { label: 'Area', title: 'Area chart', icon: 'bezier' },
    column: { label: 'Bar', title: 'Vertical bar chart', icon: 'bar-chart-fill' },
    bar: { label: 'Bar', title: 'Horizontal bar chart', icon: 'bar-chart-steps' },
    combo: { label: 'Combo', title: 'Combined bar and line chart', icon: 'bar-chart-line' },
};
const CHART_PREF_PREFIX = 'itams.analytics.chart.';

function chartSlug(value) {
    return String(value || 'chart').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'chart';
}

/** Reads only a chart preference (never data) from localStorage; invalid values fall back safely. */
export function storedChartType(storageKey, allowed, fallback) {
    const list = asArray(allowed).filter((t) => CHART_TYPE_META[t]);
    if (!storageKey || !list.length) { return fallback; }
    try {
        const value = window.localStorage.getItem(CHART_PREF_PREFIX + storageKey);
        if (value && list.includes(value)) { return value; }
    } catch (e) { /* storage blocked or private mode */ }
    return list.includes(fallback) ? fallback : list[0];
}

function saveChartType(storageKey, value) {
    if (!storageKey) { return; }
    try { window.localStorage.setItem(CHART_PREF_PREFIX + storageKey, value); } catch (e) { /* ignore */ }
}

/**
 * Compact icon segmented control with accessible tooltips, aria labels and arrow-key navigation.
 * Only options appropriate to the dataset are passed in `types`.
 */
export function chartTypeSwitcher({ types, value, storageKey = '', label = 'Chart type', onChange }) {
    const allowed = asArray(types).filter((t) => CHART_TYPE_META[t]);
    let current = allowed.includes(value) ? value : allowed[0];
    if (!allowed.length) { return null; }

    const buttons = allowed.map((t) => {
        const meta = CHART_TYPE_META[t];
        return h('button', {
            type: 'button',
            class: 'ana-seg__btn ana-seg__btn--icon',
            title: meta.title,
            'aria-label': meta.title,
            'aria-pressed': t === current ? 'true' : 'false',
            tabindex: t === current ? '0' : '-1',
            dataset: { chartType: t },
        }, icon(meta.icon));
    });

    const select = (next, { focus = false, notify = true, persist = true } = {}) => {
        if (!allowed.includes(next)) { return; }
        current = next;
        buttons.forEach((btn) => {
            const on = btn.dataset.chartType === next;
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            btn.tabIndex = on ? 0 : -1;
            if (on && focus) { btn.focus(); }
        });
        if (persist) { saveChartType(storageKey, next); }
        if (notify && typeof onChange === 'function') { onChange(next); }
    };

    buttons.forEach((btn, index) => {
        btn.addEventListener('click', () => {
            if (btn.dataset.chartType !== current) { select(btn.dataset.chartType); }
        });
        btn.addEventListener('keydown', (event) => {
            let target = null;
            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { target = (index + 1) % buttons.length; }
            else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { target = (index - 1 + buttons.length) % buttons.length; }
            else if (event.key === 'Home') { target = 0; }
            else if (event.key === 'End') { target = buttons.length - 1; }
            if (target === null) { return; }
            event.preventDefault();
            select(buttons[target].dataset.chartType, { focus: true });
        });
    });
    select(current, { notify: false, persist: false });
    const el = h('div', { class: 'ana-seg ana-seg--icons', role: 'group', 'aria-label': label }, buttons);
    return { el, getValue: () => current, setValue: (next, opts) => select(next, opts) };
}

/* ---------- Chart figure + fallback table ---------- */
function columnHeaderLabel(header) {
    if (typeof header === 'string') { return header; }
    if (header && typeof header === 'object') { return header.label || header.id || ''; }
    return '';
}

export function fallbackTable(data) {
    const rows = asArray(data);
    if (!rows.length) { return h('div'); }
    const headers = asArray(rows[0]);
    const keep = [];
    headers.forEach((header, index) => {
        const label = columnHeaderLabel(header);
        if (label) { keep.push({ index, label }); }
    });
    const table = h('table', { class: 'table table-itams ana-table' },
        h('thead', {}, h('tr', {}, keep.map((c) => h('th', { scope: 'col', text: c.label })))),
        h('tbody', {}, rows.slice(1).map((row) => h('tr', {}, keep.map((c) => {
            const value = asArray(row)[c.index];
            const text = value === null || value === undefined ? '\u2014' : (typeof value === 'number' ? fmtNum(value, Number.isInteger(value) ? 0 : 2) : String(value));
            return h('td', { text });
        })))));
    return h('div', { class: 'ana-table-wrap' }, table);
}

export function chartFigure(registry, { type = 'line', data = [], options = {}, height = 'md', title = 'Analytics chart', chartKey = '', formats = null, emptyTitle, emptyText }) {
    const rows = asArray(data);
    if (rows.length < 2) {
        return chartEmpty(emptyTitle || 'No chart data available', emptyText || 'Try a wider date range or different filters.');
    }
    const area = h('div', { class: 'ana-chart ana-chart--' + height, role: 'img', 'aria-label': title + ' chart' });
    const fallback = h('div', { class: 'ana-chart-fallback', hidden: true },
        h('p', { class: 'ana-chart-fallback__msg', 'data-chart-error': '' }),
        fallbackTable(data));
    const figure = h('div', { class: 'ana-figure' }, area, fallback);
    figure.__chartArea = area;
    if (registry) {
        registry.register({ area, fallback, type, data, options, formats, chartKey });
    }
    return figure;
}

export function chartBlock(registry, {
    title, icon: glyph, sub, meta, tools, type = 'line', chartTypes = null, chartKey = '', formats = null,
    data = [], options = {}, height = 'md', notes = [], legend = null, emptyTitle, emptyText,
}) {
    const rows = asArray(data);
    const types = asArray(chartTypes).filter((t) => CHART_TYPE_META[t]);
    const storageKey = chartKey || chartSlug(title);
    const selected = types.length ? storedChartType(storageKey, types, type) : type;
    const visibleTypes = types.length > 1 && rows.length > 1 ? types : [];
    let switcher = null;
    let body;
    if (rows.length > 1) {
        const figure = chartFigure(registry, { type: selected, data, options, height, title, chartKey: storageKey, formats });
        const area = figure.__chartArea;
        if (visibleTypes.length && area) {
            switcher = chartTypeSwitcher({
                types: visibleTypes,
                value: selected,
                storageKey,
                label: title + ' chart type',
                onChange: (nextType) => {
                    if (registry?.setType) { registry.setType(area, nextType); }
                },
            });
        }
        body = figure;
    } else {
        body = chartEmpty(emptyTitle || 'No chart data available', emptyText || 'Try a wider date range or different filters.');
    }
    const toolsNode = switcher
        ? h('div', { class: 'ana-card__toolgroup' }, switcher.el, tools || null)
        : tools;
    return panelCard({ title, icon: glyph, sub, meta, tools: toolsNode },
        body,
        legend && rows.length > 1 ? legendList(legend) : null,
        notes.length ? h('ul', { class: 'ana-notes' }, notes.map((n) => h('li', { text: n }))) : null);
}

/* ---------- Rankings & contribution bars ---------- */
export function foldTop(items, limit = 7, otherLabel = 'Other') {
    const rows = asArray(items).slice().sort((a, b) => toNumber(b.value) - toNumber(a.value));
    if (rows.length <= limit) { return rows; }
    const head = rows.slice(0, Math.max(1, limit - 1));
    const rest = rows.slice(Math.max(1, limit - 1));
    const other = rest.reduce((sum, r) => sum + toNumber(r.value), 0);
    return [...head, { label: otherLabel, value: other, folded: true, foldedCount: rest.length }];
}

export function rankingList(items, {
    valueKey = 'requested_qty', secondary = null, limit = 5, unit = '', valueText = null, emptyText = 'No ranking data for the selected period.',
} = {}) {
    const rows = asArray(items).slice(0, limit);
    if (!rows.length) { return inlineEmpty(emptyText, 'list-ul'); }
    const max = Math.max(1, ...rows.map((r) => toNumber(r?.[valueKey])));
    return h('ol', { class: 'ana-rank' }, rows.map((row, i) => {
        const value = toNumber(row?.[valueKey]);
        const width = Math.max(2, Math.round((value / max) * 100));
        const name = row?.name ?? row?.department_name ?? row?.category_name ?? row?.product_name ?? row?.asset_id ?? 'Unknown';
        const meta = typeof secondary === 'function' ? secondary(row) : (secondary && row?.[secondary] ? String(row[secondary]) : '');
        const valueLabel = typeof valueText === 'function' ? valueText(row, value) : `${fmtNum(value)}${unit ? ' ' + unit : ''}`;
        return h('li', { class: 'ana-rank__item' },
            h('span', { class: 'ana-rank__num', 'aria-hidden': 'true', text: String(i + 1) }),
            h('div', { class: 'ana-rank__body' },
                h('div', { class: 'ana-rank__row' },
                    h('span', { class: 'ana-rank__name', text: String(name), title: String(name) }),
                    h('span', { class: 'ana-rank__val', text: valueLabel })),
                meta ? h('span', { class: 'ana-rank__meta', text: meta }) : null,
                h('div', { class: 'ana-rank__track', 'aria-hidden': 'true' },
                    h('span', { class: 'ana-rank__fill', style: `width:${width}%` }))));
    }));
}

export function contributionBlock(items, { unit = '', limit = 7, otherLabel = 'Other' } = {}) {
    const folded = foldTop(asArray(items).map((it) => ({
        label: String(it.label ?? 'Unknown'),
        value: toNumber(it.value),
    })).filter((it) => it.value > 0), limit, otherLabel);
    if (!folded.length) { return inlineEmpty('No contribution data for the selected period.', 'pie-chart'); }
    const total = folded.reduce((sum, r) => sum + r.value, 0);
    const colored = folded.map((it, index) => ({ ...it, swatch: index % 7, pct: total > 0 ? (it.value / total) * 100 : 0 }));
    const bar = h('div', {
        class: 'ana-contrib__bar',
        role: 'img',
        'aria-label': 'Contribution breakdown: ' + colored.map((r) => `${r.label} ${fmtPct(r.pct)}`).join(', '),
    }, colored.map((it) => h('span', {
        class: 'ana-contrib__seg ana-swatch-' + it.swatch,
        style: `width:${it.pct.toFixed(2)}%`,
        title: `${it.label}: ${fmtNum(it.value)}${unit ? ' ' + unit : ''} (${fmtPct(it.pct)})`,
    })));
    const legend = h('ul', { class: 'ana-contrib__legend' }, colored.map((it) => h('li', {},
        h('span', { class: 'ana-contrib__swatch ana-swatch-' + it.swatch, 'aria-hidden': 'true' }),
        h('span', { class: 'ana-contrib__name', text: it.label }),
        h('span', { class: 'ana-contrib__count', text: fmtNum(it.value) }),
        h('span', { class: 'ana-contrib__pct', text: fmtPct(it.pct) }))));
    return h('div', { class: 'ana-contrib' }, bar, legend);
}

/* ---------- Stock movement performance component (Overview + Inventory) ---------- */
export function movementPerformance(registry, movementRows, {
    title = 'Stock movement trend',
    icon: glyph = 'bar-chart',
    sub = 'Recorded receipts, completed issuances and returns by month.',
} = {}) {
    const rows = asArray(movementRows).filter((r) => r && typeof r === 'object');
    if (!rows.length) {
        return panelCard({ title, icon: glyph, sub },
            chartFigure(registry, { title, data: [], emptyTitle: 'No stock movements recorded', emptyText: 'No receipts, issuances or returns were recorded in the selected period.' }));
    }
    const totals = rows.reduce((acc, r) => ({
        received: acc.received + toNumber(r.received),
        issued: acc.issued + toNumber(r.issued),
        returned: acc.returned + toNumber(r.returned),
    }), { received: 0, issued: 0, returned: 0 });
    const net = totals.received + totals.returned - totals.issued;
    const stats = [
        statCell('Receipts', fmtNum(totals.received), 'Accepted units', { stat: 'flow', active: true }),
        statCell('Issued', fmtNum(totals.issued), 'Completed issuances', { stat: 'flow', active: true }),
        statCell('Returns', fmtNum(totals.returned), 'Completed returns', { stat: 'flow', active: true }),
        statCell('Net movement', (net > 0 ? '+' : '') + fmtNum(net), 'Receipts + returns \u2212 issued', { stat: 'net' }),
    ];
    const host = h('div', { class: 'ana-chart-host' });
    let mode = 'flow';
    const chartTypeState = {
        flow: storedChartType('stock-movement.flow', ['combo', 'line', 'column'], 'combo'),
        net: storedChartType('stock-movement.net', ['line', 'column'], 'line'),
    };
    const typeHost = h('div', { class: 'ana-chart-typeswitch' });
    let typeSwitcher = null;
    const flowTypes = ['line', 'column', 'combo'];
    const netTypes = ['line', 'column'];
    const renderTypeSwitcher = () => {
        const types = mode === 'net' ? netTypes : flowTypes;
        typeSwitcher = chartTypeSwitcher({
            types,
            value: chartTypeState[mode],
            storageKey: 'stock-movement.' + mode,
            label: title + ' visualization type',
            onChange: (nextType) => {
                chartTypeState[mode] = nextType;
                draw();
            },
        });
        typeHost.replaceChildren(typeSwitcher ? typeSwitcher.el : '');
    };
    const buttons = [
        { value: 'flow', label: 'Flow activity' },
        { value: 'net', label: 'Net change' },
    ];
    const segButtons = buttons.map((b) => h('button', {
        type: 'button',
        class: 'ana-seg__btn' + (b.value === mode ? ' is-active' : ''),
        'aria-pressed': b.value === mode ? 'true' : 'false',
        dataset: { mode: b.value },
        text: b.label,
    }));
    const seg = h('div', { class: 'ana-seg', role: 'group', 'aria-label': 'Stock movement chart metric' }, segButtons);

    const syncActiveStats = () => {
        stats.forEach((node) => {
            const stat = node.dataset.stat;
            const active = mode === 'net' ? stat === 'net' : stat === 'flow';
            node.classList.toggle('is-active', active);
        });
    };
    const draw = () => {
        segButtons.forEach((b) => {
            const on = b.dataset.mode === mode;
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        syncActiveStats();
        if (mode === 'net') {
            const nets = rows.map((r) => toNumber(r.net, toNumber(r.received) + toNumber(r.returned) - toNumber(r.issued)));
            const min = Math.min(0, ...nets);
            const data = [['Month', 'Net movement'], ...rows.map((r, i) => [fmtMonthShort(r.period), nets[i]])];
            const netType = chartTypeState.net;
            host.replaceChildren(chartFigure(registry, {
                type: netType,
                data,
                height: 'md',
                title: `${title}: net change by month`,
                chartKey: 'stock-movement.net',
                options: (theme) => ({
                    legend: { position: 'none' },
                    areaFill: netType === 'line',
                    colors: [theme.primary],
                    vAxis: { viewWindow: { min } },
                }),
            }));
            return;
        }
        const data = [
            ['Month', 'Received', 'Issued', 'Returned'],
            ...rows.map((r) => [fmtMonthShort(r.period), toNumber(r.received), toNumber(r.issued), toNumber(r.returned)]),
        ];
        const flowType = chartTypeState.flow;
        host.replaceChildren(chartFigure(registry, {
            type: flowType,
            data,
            height: 'md',
            title: `${title}: receipts, issues and returns by month`,
            chartKey: 'stock-movement.flow',
            options: (theme) => ({
                legend: { position: 'bottom', alignment: 'center' },
                areaFill: flowType === 'line',
                colors: [theme.primary, theme.green, theme.yellow],
                series: {
                    0: { color: theme.primary },
                    1: { color: theme.green },
                    2: {
                        color: theme.yellow,
                        ...(flowType === 'combo' || flowType === 'line'
                            ? { type: 'line', lineWidth: 2.75, pointSize: 0, curveType: 'function' }
                            : { type: 'bars' }),
                    },
                },
            }),
        }));
    };
    segButtons.forEach((btn) => btn.addEventListener('click', () => {
        if (mode === btn.dataset.mode) { return; }
        mode = btn.dataset.mode;
        renderTypeSwitcher();
        draw();
    }));
    renderTypeSwitcher();
    draw();

    return panelCard({ title, icon: glyph, sub, tools: h('div', { class: 'ana-card__toolgroup' }, typeHost, seg) },
        h('div', { class: 'ana-stats' }, stats),
        host);
}
