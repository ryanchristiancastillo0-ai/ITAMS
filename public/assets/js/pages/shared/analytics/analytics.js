/*
 * Analytics & Forecasting page controller.
 * Owns filter state, tab navigation, caching, loading/error states, server-side exports and the
 * shared chart registry. Each workspace lives in ./panels and renders only real API data.
 */
import { h } from '../../../core/dom.js';
import { toast } from '../../../core/toast.js';
import {
    getAnalyticsOptions,
    downloadAnalyticsExport,
} from '../../../services/analyticsService.js';
import { createChartRegistry } from './charts.js';
import {
    asArray, asObject, icon, fmtDate, fmtTimestamp, todayIso, addDays,
} from './analyticsUi.js';
import * as overviewPanel from './panels/overview.js';
import * as inventoryPanel from './panels/inventory.js';
import * as demandPanel from './panels/demand.js';
import * as maintenancePanel from './panels/maintenance.js';
import * as reorderPanel from './panels/reorder.js';
import * as financialPanel from './panels/financial.js';
import * as insightsPanel from './panels/insights.js';

const PANELS = {
    overview: overviewPanel,
    inventory: inventoryPanel,
    demand: demandPanel,
    maintenance: maintenancePanel,
    reorder: reorderPanel,
    financial: financialPanel,
    insights: insightsPanel,
};

const TAB_LABELS = {
    overview: 'Overview',
    inventory: 'Inventory',
    demand: 'Demand Forecasting',
    maintenance: 'Repairs & Maintenance',
    reorder: 'Reorder Recommendations',
    financial: 'Financial Analytics',
    insights: 'Insights',
};

const charts = createChartRegistry();
const state = {
    tab: 'overview',
    filters: { start: '', end: '', product_id: '', horizon: '30' },
    cache: new Map(),
    requestSeq: 0,
    exporting: false,
    busy: false,
};

let elements = null;

function defaultFilters() {
    const end = todayIso();
    return { start: addDays(end, -89), end, product_id: '', horizon: '30' };
}

function scheduleRedraw() {
    requestAnimationFrame(() => {
        charts.prune();
        charts.redrawVisible();
    });
}

function setStatus(message) {
    if (elements?.status) { elements.status.textContent = message || ''; }
}

function setBusy(busy, spin = false) {
    state.busy = Boolean(busy);
    if (!elements) { return; }
    elements.root.setAttribute('aria-busy', busy ? 'true' : 'false');
    elements.refreshBtn?.toggleAttribute('disabled', Boolean(busy));
    elements.refreshIcon?.classList.toggle('ana-spin', Boolean(busy && spin));
}

function filterParams() {
    return {
        start: state.filters.start,
        end: state.filters.end,
        product_id: state.filters.product_id,
        horizon: state.filters.horizon,
    };
}

function cacheKey(tab, params) {
    return tab + '|' + JSON.stringify(params);
}

function payloadRange(data) {
    if (data && data.overview && typeof data.overview === 'object' && data.overview.range) {
        return asObject(data.overview.range);
    }
    if (data && data.range) { return asObject(data.range); }
    return {};
}

function updateUpdatedLabel(data, at) {
    if (!elements?.updated) { return; }
    const range = payloadRange(data);
    const parts = [];
    if (range.start && range.end) { parts.push(`${fmtDate(range.start)} \u2013 ${fmtDate(range.end)}`); }
    parts.push(`Updated ${fmtTimestamp(at instanceof Date ? at : new Date())}`);
    elements.updated.textContent = parts.join(' \u00B7 ');
}

function updateFilterCount() {
    if (!elements) { return; }
    let count = 0;
    if (state.filters.product_id) { count++; }
    if (String(state.filters.horizon) !== '30') { count++; }
    if (elements.filterCount) {
        elements.filterCount.hidden = count === 0;
        elements.filterCount.textContent = String(count);
    }
    elements.toggleFilters?.setAttribute('aria-label', count ? `Advanced filters (${count} active)` : 'Advanced filters');
}

function syncPresetButtons() {
    if (!elements) { return; }
    const start = state.filters.start;
    const end = state.filters.end;
    const isCurrentEnd = end === todayIso();
    elements.presetButtons.forEach((btn) => {
        const days = Number(btn.dataset.rangePreset);
        let exact = false;
        if (isCurrentEnd && start && end) {
            const span = Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000) + 1;
            exact = span === days;
        }
        btn.classList.toggle('is-active', exact);
        btn.setAttribute('aria-pressed', exact ? 'true' : 'false');
    });
}

function applyFiltersToControls() {
    if (!elements) { return; }
    const f = state.filters;
    if (elements.start && elements.start.value !== f.start) { elements.start.value = f.start; }
    if (elements.end && elements.end.value !== f.end) { elements.end.value = f.end; }
    if (elements.product && elements.product.value !== f.product_id) { elements.product.value = f.product_id; }
    if (elements.horizon && elements.horizon.value !== f.horizon) { elements.horizon.value = f.horizon; }
    syncPresetButtons();
    updateFilterCount();
}

function setAdvancedOpen(open) {
    if (!elements?.advanced || !elements?.toggleFilters) { return; }
    elements.advanced.hidden = !open;
    elements.toggleFilters.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function resetFilters() {
    state.filters = defaultFilters();
    state.cache.clear();
    applyFiltersToControls();
    setAdvancedOpen(false);
    loadCurrent(false).catch(() => {});
}

function syncFiltersFromControls(changed = '') {
    if (!elements) { return; }
    let start = elements.start?.value || state.filters.start;
    let end = elements.end?.value || state.filters.end;
    if (start && end && start > end) {
        if (changed === 'start') { end = start; }
        else { start = end; }
        if (elements.start) { elements.start.value = start; }
        if (elements.end) { elements.end.value = end; }
    }
    state.filters = {
        start,
        end,
        product_id: elements.product?.value || '',
        horizon: elements.horizon?.value || '30',
    };
    state.cache.clear();
    syncPresetButtons();
    updateFilterCount();
    loadCurrent(false).catch(() => {});
}

function renderSkeleton(panel, tab) {
    charts.prune();
    panel.setAttribute('aria-busy', 'true');
    const label = TAB_LABELS[tab] || 'analytics';
    panel.replaceChildren(h('div', { class: 'ana-loading', 'aria-label': `Loading ${label}` },
        h('div', { class: 'ana-skel ana-skel--summary' }),
        h('div', { class: 'ana-skel-grid' },
            h('div', {}, h('div', { class: 'ana-skel ana-skel--row' }), h('div', { class: 'ana-skel' })),
            h('div', {}, h('div', { class: 'ana-skel ana-skel--row' }), h('div', { class: 'ana-skel' })))));
}

function renderError(panel, err, retry) {
    charts.prune();
    panel.removeAttribute('aria-busy');
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const message = err?.message || (offline
        ? 'You appear to be offline. Reconnect and try again.'
        : 'Analytics could not be loaded. Please try again.');
    const retryBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, icon('arrow-clockwise'), h('span', { text: 'Try again' }));
    retryBtn.addEventListener('click', retry);
    panel.replaceChildren(h('section', { class: 'panel ana-card' },
        h('div', { class: 'empty-state empty-state--inline', role: 'alert' },
            h('span', { class: 'empty-state__icon empty-state__icon--danger', 'aria-hidden': 'true' }, icon('exclamation-triangle')),
            h('h2', { class: 'empty-state__title', text: offline ? 'You are offline' : 'Analytics could not be loaded' }),
            h('p', { class: 'empty-state__text', text: message }),
            offline ? h('p', { class: 'ana-muted', text: 'Charts also need an internet connection the first time Google Charts loads; cached figures and table fallbacks remain viewable once data is loaded.' }) : null,
            retryBtn)));
}

function renderPanel(tab, panel, data, token, params) {
    const renderer = PANELS[tab];
    let output;
    try {
        output = renderer.render(data, {
            registry: charts,
            params,
            registerRedraw: scheduleRedraw,
        });
    } catch (err) {
        console.error('Analytics render failed', err);
        renderError(panel, err, () => { loadCurrent(true).catch(() => {}); });
        return false;
    }
    panel.removeAttribute('aria-busy');
    panel.dataset.renderToken = String(token);
    if (output && output.nodeType) {
        panel.replaceChildren(output);
    } else {
        panel.replaceChildren();
    }
    charts.prune();
    scheduleRedraw();
    return true;
}

async function loadCurrent(force = false) {
    if (!elements) { return; }
    const tab = state.tab;
    const handler = PANELS[tab];
    const panel = elements.panels[tab];
    if (!handler || !panel) { return; }

    const params = filterParams();
    const key = cacheKey(tab, params);

    if (!force && state.cache.has(key)) {
        const entry = state.cache.get(key);
        const token = ++state.requestSeq;
        setBusy(false, false);
        renderPanel(tab, panel, entry.data, token, params);
        updateUpdatedLabel(entry.data, entry.at);
        setStatus(`${TAB_LABELS[tab]} loaded from this session's cache.`);
        return;
    }

    const token = ++state.requestSeq;
    renderSkeleton(panel, tab);
    setBusy(true, true);
    setStatus(`Loading ${String(TAB_LABELS[tab] || 'analytics').toLowerCase()}\u2026`);

    try {
        const data = await handler.load(params);
        const at = new Date();
        if (token !== state.requestSeq || state.tab !== tab) { return; }
        state.cache.set(key, { data, at });
        setBusy(false, true);
        const rendered = renderPanel(tab, panel, data, token, params);
        if (!rendered) {
            setStatus(`Could not display ${TAB_LABELS[tab]}.`);
            return;
        }
        updateUpdatedLabel(data, at);
        setStatus(`${TAB_LABELS[tab]} loaded.`);
    } catch (err) {
        if (token !== state.requestSeq || state.tab !== tab) { return; }
        console.error('Analytics load failed', err);
        renderError(panel, err, () => { loadCurrent(true).catch(() => {}); });
        setStatus(`Could not load ${String(TAB_LABELS[tab] || 'analytics').toLowerCase()}.`);
        toast(err?.message || 'Could not load analytics. Please try again.', 'danger');
    } finally {
        if (token === state.requestSeq) {
            setBusy(false, true);
        }
    }
}

function activateTab(tab, { focus = false, load = true } = {}) {
    if (!PANELS[tab] || !elements) { return; }
    state.tab = tab;
    elements.tabs.forEach((btn) => {
        const on = btn.dataset.tab === tab;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
        btn.tabIndex = on ? 0 : -1;
        if (on && focus) { btn.focus(); }
    });
    Object.entries(elements.panels).forEach(([name, panel]) => {
        panel.hidden = name !== tab;
    });
    if (load) {
        loadCurrent(false).catch(() => {});
        scheduleRedraw();
    }
}

function closeExportMenu() {
    if (!elements?.exportToggle) { return; }
    try {
        const menu = elements.exportToggle.parentElement?.querySelector('.dropdown-menu');
        if (window.bootstrap?.Dropdown && typeof window.bootstrap.Dropdown.getOrCreateInstance === 'function') {
            window.bootstrap.Dropdown.getOrCreateInstance(elements.exportToggle).hide();
        } else {
            menu?.classList.remove('show');
            elements.exportToggle.setAttribute('aria-expanded', 'false');
        }
    } catch (err) { /* closing the menu is cosmetic */ }
}

async function runExport(format) {
    if (state.exporting || !elements) { return; }
    const dataset = state.tab;
    const isExcel = format === 'xlsx';
    const formatLabel = isExcel ? 'Excel workbook' : 'CSV file';
    const buttons = elements.exportButtons;

    state.exporting = true;
    buttons.forEach((btn) => { btn.disabled = true; });
    elements.exportToggle?.setAttribute('aria-busy', 'true');
    if (elements.exportLabel) { elements.exportLabel.textContent = 'Preparing\u2026'; }
    closeExportMenu();
    setStatus(`Preparing ${formatLabel} export\u2026`);

    try {
        const payload = {
            dataset,
            format,
            start: state.filters.start,
            end: state.filters.end,
            horizon: state.filters.horizon,
        };
        if (state.filters.product_id) { payload.product_id = state.filters.product_id; }
        const filename = await downloadAnalyticsExport(payload);
        toast(`${formatLabel} downloaded: ${filename}`, 'success');
        setStatus(`${formatLabel} downloaded.`);
    } catch (err) {
        console.error('Analytics export failed', err);
        const message = err?.message || `Could not export the ${formatLabel}. Please try again.`;
        toast(message, 'danger');
        setStatus('Export failed.');
    } finally {
        state.exporting = false;
        buttons.forEach((btn) => { btn.disabled = false; });
        elements.exportToggle?.removeAttribute('aria-busy');
        if (elements.exportLabel) { elements.exportLabel.textContent = 'Export'; }
    }
}

async function populateOptions() {
    const select = elements?.product;
    if (!select) { return; }
    try {
        const options = await getAnalyticsOptions();
        const products = asArray(asObject(options).products);
        const current = state.filters.product_id;
        select.replaceChildren(
            h('option', { value: '' }, 'Default (first product)'),
            ...products.map((p) => h('option', { value: String(p.id) }, `${p.name || 'Unnamed product'} (${p.id})`)));
        if (current && products.some((p) => String(p.id) === current)) {
            select.value = current;
        } else {
            select.value = '';
            state.filters.product_id = '';
        }
        updateFilterCount();
    } catch (err) {
        console.warn('Analytics options could not be loaded; using default product selection.', err);
    }
}

function bindEvents() {
    elements.tabs.forEach((btn, index) => {
        btn.addEventListener('click', () => {
            if (state.tab === btn.dataset.tab) { return; }
            activateTab(btn.dataset.tab);
        });
        btn.addEventListener('keydown', (event) => {
            let target = null;
            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { target = (index + 1) % elements.tabs.length; }
            else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { target = (index - 1 + elements.tabs.length) % elements.tabs.length; }
            else if (event.key === 'Home') { target = 0; }
            else if (event.key === 'End') { target = elements.tabs.length - 1; }
            if (target === null) { return; }
            event.preventDefault();
            const next = elements.tabs[target];
            const tab = next.dataset.tab;
            activateTab(tab, { focus: true });
        });
    });

    elements.refreshBtn?.addEventListener('click', () => {
        const params = filterParams();
        state.cache.delete(cacheKey(state.tab, params));
        loadCurrent(true).catch(() => {});
    });

    elements.start?.addEventListener('change', () => syncFiltersFromControls('start'));
    elements.end?.addEventListener('change', () => syncFiltersFromControls('end'));
    elements.product?.addEventListener('change', () => syncFiltersFromControls('product'));
    elements.horizon?.addEventListener('change', () => syncFiltersFromControls('horizon'));

    elements.presetButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const days = Number(btn.dataset.rangePreset);
            if (!Number.isFinite(days) || days <= 0) { return; }
            const end = todayIso();
            state.filters.start = addDays(end, -(days - 1));
            state.filters.end = end;
            state.cache.clear();
            applyFiltersToControls();
            loadCurrent(false).catch(() => {});
        });
    });

    elements.toggleFilters?.addEventListener('click', () => {
        const isOpen = elements.toggleFilters.getAttribute('aria-expanded') === 'true';
        setAdvancedOpen(!isOpen);
    });

    elements.resetBtn?.addEventListener('click', resetFilters);

    elements.exportButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const format = btn.dataset.exportFormat === 'xlsx' ? 'xlsx' : 'csv';
            runExport(format).catch(() => {});
        });
    });

    // Keep keyboard users out of the closed export menu.
    const menu = elements.exportToggle?.parentElement?.querySelector('.dropdown-menu');
    if (elements.exportToggle && menu) {
        elements.exportToggle.parentElement.addEventListener('show.bs.dropdown', () => {
            elements.exportToggle.setAttribute('aria-expanded', 'true');
        });
        elements.exportToggle.parentElement.addEventListener('hide.bs.dropdown', () => {
            elements.exportToggle.setAttribute('aria-expanded', 'false');
        });
    }
}

export async function mount(el) {
    const root = el.querySelector('[data-analytics-root]') || el;
    const tabs = Array.from(root.querySelectorAll('[data-tab]'));
    const panels = Object.fromEntries(Array.from(root.querySelectorAll('[data-tab-panel]'))
        .map((panel) => [panel.dataset.tabPanel, panel]));
    elements = {
        root,
        tabs,
        panels,
        status: root.querySelector('[data-analytics-status]'),
        updated: root.querySelector('[data-analytics-updated]'),
        refreshBtn: root.querySelector('[data-action="refresh"]'),
        refreshIcon: root.querySelector('[data-refresh-icon]'),
        start: root.querySelector('[data-filter="start"]'),
        end: root.querySelector('[data-filter="end"]'),
        product: root.querySelector('[data-filter="product_id"]'),
        horizon: root.querySelector('[data-filter="horizon"]'),
        advanced: root.querySelector('[data-advanced-filters]'),
        toggleFilters: root.querySelector('[data-action="toggle-filters"]'),
        filterCount: root.querySelector('[data-filter-count]'),
        resetBtn: root.querySelector('[data-action="reset-filters"]'),
        exportToggle: root.querySelector('[data-export-toggle]'),
        exportLabel: root.querySelector('[data-export-label]'),
        exportButtons: Array.from(root.querySelectorAll('[data-action="export"]')),
        presetButtons: Array.from(root.querySelectorAll('[data-range-preset]')),
    };

    state.filters = defaultFilters();
    state.cache.clear();
    state.tab = 'overview';
    applyFiltersToControls();
    setAdvancedOpen(false);
    bindEvents();

    // Options populate the product filter without blocking the first workspace render.
    populateOptions().catch(() => {});
    activateTab('overview');
}
