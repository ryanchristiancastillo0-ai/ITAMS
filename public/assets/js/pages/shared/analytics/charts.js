/*
 * Theme-aware Google Charts layer for Analytics.
 * Charts read ITAMS CSS tokens at draw time, redraw on theme/sidebar/resize/tab changes, and degrade to a
 * visible fallback table when Google Charts cannot load (offline or blocked).
 *
 * Chart-only enhancements: subtle animated line/area styling, minimal grids, compact legends, theme-aware
 * HTML tooltips, in-panel type switching (line / bar / combo) and animation modes that never replay on resize.
 */

let loaderPromise = null;
const GOOGLE_URL = 'https://www.gstatic.com/charts/loader.js';

function withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
        let done = false;
        const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('Google Charts took too long to load.')); } }, ms);
        promise.then((v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } }, (e) => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    });
}

/** Load Google Charts once; a failed attempt is retried on a later call (e.g. after reconnecting). */
export function loadGoogleCharts() {
    if (window.google?.charts && window.google?.visualization) { return Promise.resolve(window.google); }
    if (loaderPromise) { return loaderPromise; }
    loaderPromise = new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
            if (settled) { return; }
            settled = true;
            loaderPromise = null;
            reject(err instanceof Error ? err : new Error(String(err || 'Google Charts could not be loaded.')));
        };
        const finish = () => {
            if (settled) { return; }
            if (window.google?.charts && window.google?.visualization) { settled = true; resolve(window.google); return; }
            fail(new Error('Google Charts is unavailable.'));
        };
        const ready = () => {
            try {
                window.google.charts.load('current', { packages: ['corechart'], language: 'en' });
                window.google.charts.setOnLoadCallback(finish);
            } catch (err) { fail(err); }
        };
        let script = document.querySelector('script[data-google-charts="1"]');
        if (script && script.dataset.googleLoaded === '1') { ready(); return; }
        if (!script) {
            script = document.createElement('script');
            script.src = GOOGLE_URL;
            script.async = true;
            script.dataset.googleCharts = '1';
            document.head.append(script);
        }
        script.addEventListener('load', () => { script.dataset.googleLoaded = '1'; ready(); }, { once: true });
        script.addEventListener('error', () => { script.remove(); fail(new Error('Google Charts could not be loaded. Check your connection.')); }, { once: true });
        setTimeout(() => { if (!settled && !(window.google?.charts && window.google?.visualization)) { fail(new Error('Google Charts timed out. Check your connection.')); } }, 9000);
    }).catch((err) => { loaderPromise = null; throw err; });
    return loaderPromise;
}

export function prefersReducedMotion() {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function chartTheme() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name, fallback) => (cs.getPropertyValue(name).trim() || fallback);
    return {
        text: v('--text-primary', '#171a21'),
        textSecondary: v('--text-secondary', '#515866'),
        muted: v('--text-muted', '#677181'),
        grid: v('--border-subtle', '#eef0f3'),
        axis: v('--border-default', '#e4e8ed'),
        border: v('--border-default', '#e4e8ed'),
        surface: v('--surface-primary', '#ffffff'),
        font: v('--font', '"DM Sans", system-ui, sans-serif'),
        primary: v('--chart-primary', '#477fe7'),
        secondary: v('--chart-secondary', '#acd3f9'),
        green: v('--chart-green', '#58b78b'),
        yellow: v('--chart-yellow', '#e8be68'),
        neutral: v('--chart-neutral', '#e8edf3'),
        red: v('--chart-red', '#e08a8a'),
    };
}

export function chartPalette(theme = chartTheme()) {
    return [theme.primary, theme.green, theme.yellow, theme.secondary, theme.muted, theme.red];
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function mergeOptions(base, extra) {
    const out = { ...(base || {}) };
    Object.entries(extra || {}).forEach(([key, value]) => {
        if (value === undefined) { return; }
        out[key] = isPlainObject(value) && isPlainObject(out[key]) ? mergeOptions(out[key], value) : value;
    });
    return out;
}

const AXIS_TEXT = (theme) => ({
    color: theme.muted, fontName: theme.font, fontSize: 11,
});
const AXIS_TITLE = (theme) => ({
    color: theme.muted, fontName: theme.font, fontSize: 11, italic: false,
});
function categoryAxisOptions(theme, extra = {}) {
    return mergeOptions({
        textStyle: AXIS_TEXT(theme),
        titleTextStyle: AXIS_TITLE(theme),
        gridlines: { color: 'transparent' },
        minorGridlines: { color: 'transparent' },
        baselineColor: theme.axis,
        baselineColor2: 'transparent',
    }, extra);
}
function valueAxisOptions(theme, extra = {}) {
    return mergeOptions({
        textStyle: AXIS_TEXT(theme),
        titleTextStyle: AXIS_TITLE(theme),
        gridlines: { color: theme.grid, count: 4 },
        minorGridlines: { color: 'transparent' },
        baselineColor: theme.axis,
        viewWindow: { min: 0 },
        format: 'short',
    }, extra);
}
const AXIS_EXTRAS = ['hAxis', 'vAxis'];

/** Animation presets per draw reason. Resize/theme redraws never animate. */
const ANIMATIONS = {
    initial: { startup: true, duration: 850, easing: 'out' },
    update: { startup: true, duration: 450, easing: 'out' },
    switch: { startup: true, duration: 180, easing: 'out' },
    none: { startup: false, duration: 0 },
};

function animationFor(mode) {
    if (prefersReducedMotion()) { return { startup: false, duration: 0 }; }
    return ANIMATIONS[mode] || ANIMATIONS.none;
}

/** Group width scales with the number of categories so a few bars never look excessively wide. */
function groupWidthFor(rows) {
    if (!Number.isFinite(rows) || rows <= 0) { return '56%'; }
    if (rows <= 2) { return '46%'; }
    if (rows <= 4) { return '52%'; }
    if (rows <= 7) { return '58%'; }
    if (rows <= 12) { return '62%'; }
    return '65%';
}

function chartAreaFor(type, width, hasLegend) {
    let chartArea;
    if (type === 'pie') { chartArea = { left: 8, right: 8, top: 8, bottom: 44 }; }
    else if (type === 'bar') { chartArea = { left: 142, right: 26, top: 16, bottom: 40 }; }
    else { chartArea = { left: 56, right: 20, top: 18, bottom: hasLegend ? 48 : 40 }; }
    if (width && width < 480) {
        if (type === 'pie') { chartArea = { left: 4, right: 4, top: 6, bottom: 40 }; }
        else if (type === 'bar') { chartArea = { left: 96, right: 14, top: 12, bottom: 38 }; }
        else { chartArea = { left: 44, right: 10, top: 14, bottom: hasLegend ? 44 : 36 }; }
    }
    return chartArea;
}

export function baseChartOptions(theme, width, type, extra = {}, animConfig = null, context = {}) {
    const chartType = String(type || 'line');
    const rows = Math.max(0, Number(context.rows) || 0);
    const columns = Math.max(0, Number(context.columns) || 0);
    const extraCopy = { ...(extra || {}) };
    const areaFill = chartType === 'line' && extraCopy.areaFill === true;
    delete extraCopy.areaFill;
    const legendHidden = isPlainObject(extraCopy.legend) && extraCopy.legend.position === 'none';
    const chartArea = chartAreaFor(chartType === 'line' && areaFill ? 'area' : chartType, width, !legendHidden);

    // Horizontal bar charts use a discrete vertical axis and a numeric horizontal axis; all other charts the reverse.
    const hBase = chartType === 'bar' ? valueAxisOptions(theme) : categoryAxisOptions(theme);
    const vBase = chartType === 'bar' ? categoryAxisOptions(theme) : valueAxisOptions(theme);
    const animation = animConfig || (prefersReducedMotion() ? ANIMATIONS.none : ANIMATIONS.initial);

    const isSeriesChart = ['line', 'area', 'column', 'bar', 'combo'].includes(chartType);
    const seriesCount = Math.max(1, columns - 1);
    const seriesDefaults = {};
    if (isSeriesChart && chartType !== 'column' && chartType !== 'bar') {
        for (let i = 0; i < seriesCount; i++) {
            seriesDefaults[i] = { lineWidth: 2.75, pointSize: 0, curveType: 'none' };
        }
    }

    const base = {
        backgroundColor: { fill: 'transparent' },
        colors: chartPalette(theme),
        fontName: theme.font,
        fontSize: 12,
        textStyle: { color: theme.textSecondary, fontName: theme.font, fontSize: 12 },
        legend: {
            position: 'bottom', alignment: 'center',
            textStyle: { color: theme.textSecondary, fontName: theme.font, fontSize: 11 },
            maxLines: 2,
            pageTextStyle: { color: theme.muted, fontName: theme.font },
        },
        tooltip: {
            isHtml: true,
            trigger: 'focus',
            showColorCode: true,
            textStyle: { color: theme.text, fontName: theme.font, fontSize: 12 },
        },
        chartArea,
        hAxis: hBase,
        vAxis: vBase,
        animation,
        focusTarget: 'category',
        lineWidth: 2.75,
        pointSize: 0,
        areaOpacity: 0.08,
        bar: { groupWidth: groupWidthFor(rows) },
        series: seriesDefaults,
    };

    const rest = { ...extraCopy };
    AXIS_EXTRAS.forEach((k) => { delete rest[k]; });
    const merged = mergeOptions(base, rest);
    if (extraCopy.hAxis && typeof extraCopy.hAxis === 'object') { merged.hAxis = mergeOptions(hBase, extraCopy.hAxis); }
    if (extraCopy.vAxis && typeof extraCopy.vAxis === 'object') { merged.vAxis = mergeOptions(vBase, extraCopy.vAxis); }
    if (merged.vAxes && typeof merged.vAxes === 'object') {
        Object.keys(merged.vAxes).forEach((k) => { merged.vAxes[k] = mergeOptions(vBase, merged.vAxes[k] || {}); });
    }
    if (merged.hAxes && typeof merged.hAxes === 'object') {
        Object.keys(merged.hAxes).forEach((k) => { merged.hAxes[k] = mergeOptions(hBase, merged.hAxes[k] || {}); });
    }
    // Gridless/compact legend stays readable in both themes.
    if (merged.legend && merged.legend.position !== 'none') {
        merged.legend.textStyle = mergeOptions(
            { color: theme.textSecondary, fontName: theme.font, fontSize: 11 },
            merged.legend.textStyle || {});
    }
    if (chartType === 'pie') {
        merged.pieHole = merged.pieHole ?? 0.5;
        merged.pieSliceText = merged.pieSliceText ?? 'none';
        merged.pieStartAngle = merged.pieStartAngle ?? 180;
        merged.sliceBorderColor = theme.surface;
        merged.sliceBorderWidth = 2;
        merged.legend.position = merged.legend.position ?? 'bottom';
        merged.chartArea = mergeOptions(chartArea, merged.chartArea || {});
        delete merged.series;
        delete merged.focusTarget;
    }
    if (chartType === 'bar') {
        merged.bars = merged.bars ?? 'horizontal';
        merged.vAxis.textStyle = mergeOptions({ color: theme.muted, fontName: theme.font, fontSize: 10 }, merged.vAxis.textStyle || {});
    } else if (chartType === 'column') {
        merged.bars = merged.bars ?? 'vertical';
    } else if (chartType === 'combo') {
        merged.seriesType = merged.seriesType ?? 'bars';
        merged.focusTarget = 'category';
    }
    if (areaFill) {
        merged.areaOpacity = merged.areaOpacity ?? 0.08;
    }
    return merged;
}

function createChart(google, type, area, areaFill = false) {
    switch (type) {
        case 'pie': return new google.visualization.PieChart(area);
        case 'column': return new google.visualization.ColumnChart(area);
        case 'bar': return new google.visualization.BarChart(area);
        case 'combo': return new google.visualization.ComboChart(area);
        case 'area': return new google.visualization.AreaChart(area);
        case 'line':
            if (areaFill && google.visualization.AreaChart) { return new google.visualization.AreaChart(area); }
            return new google.visualization.LineChart(area);
        default: return new google.visualization.LineChart(area);
    }
}

/**
 * Owns all chart instances on the Analytics page. Entries are redrawn when CSS tokens change (theme),
 * the sidebar changes, the container resizes, or a tab/disclosure becomes visible.
 */
export function createChartRegistry() {
    const entries = new Set();
    const cleanups = [];
    const animatedKeys = new Set();
    let resizeObserver = null;
    let scheduled = false;
    let started = false;
    let themeTimer = 0;
    let sidebarTimer = 0;
    let resizeTimer = 0;

    function scheduleVisible() {
        if (scheduled) { return; }
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            entries.forEach((entry) => {
                if (entry.area?.isConnected && entry.area.offsetParent !== null) {
                    drawEntry(entry, 'auto');
                }
            });
        });
    }

    function ensureObserver() {
        if (resizeObserver || typeof ResizeObserver === 'undefined') { return; }
        // ResizeObserver fires during layout changes; debounce and never animate resize-driven redraws.
        resizeObserver = new ResizeObserver(() => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                entries.forEach((entry) => {
                    if (entry.area?.isConnected && entry.area.offsetParent !== null) {
                        drawEntry(entry, 'none');
                    }
                });
            }, 120);
        });
    }

    function observe(entry) {
        ensureObserver();
        if (resizeObserver && entry.area) {
            try { resizeObserver.observe(entry.area); } catch (e) { /* ignore */ }
        }
    }

    function showFallback(entry, err) {
        entry.area.hidden = true;
        entry.area.classList.add('is-fallback');
        if (entry.fallback) {
            entry.fallback.hidden = false;
            const msg = entry.fallback.querySelector('[data-chart-error]');
            if (msg) {
                msg.textContent = 'Chart unavailable: ' + (err?.message || 'Google Charts could not be loaded.') + ' Showing the data as a table.';
            }
        }
    }

    async function drawEntry(entry, requestedMode = 'auto') {
        if (!entries.has(entry) || !entry.area?.isConnected) { return; }
        const width = entry.area.clientWidth;
        const visible = entry.area.offsetParent !== null && width > 0;
        if (!visible) {
            entry.needsDraw = true;
            entry.force = false;
            return;
        }
        const widthChanged = entry.lastWidth === null || Math.abs(entry.lastWidth - width) > 2;
        if (!entry.needsDraw && !entry.force && !widthChanged) { return; }
        entry.lastWidth = width;
        entry.needsDraw = false;
        entry.force = false;

        // Decide the animation mode: entrance only once per chart key, short transition afterwards,
        // a quick fade for type switches, and never for resize/theme/sidebar redraws.
        let mode = 'none';
        if (requestedMode !== 'none') {
            if (entry.pendingTypeSwitch) { mode = 'switch'; }
            else if (entry.chartKey && animatedKeys.has(entry.chartKey)) { mode = 'update'; }
            else if (entry.hasDrawn) { mode = 'update'; }
            else { mode = 'initial'; }
        }

        const seq = ++entry.seq;
        try {
            const google = await loadGoogleCharts();
            if (seq !== entry.seq || !entries.has(entry) || !entry.area.isConnected) { return; }
            if (!google?.visualization) { throw new Error('Google Charts is unavailable.'); }
            if (!Array.isArray(entry.data) || entry.data.length < 2) { throw new Error('No chart data is available.'); }
            const data = google.visualization.arrayToDataTable(entry.data);
            // Optional number formats (e.g. Philippine peso in tooltips/axes).
            asArrayFormats(entry.formats).forEach((fmt) => {
                try {
                    const formatter = new google.visualization.NumberFormat({ pattern: fmt.pattern });
                    formatter.format(data, fmt.col);
                } catch (e) { /* formatting is best-effort */ }
            });
            const columns = data.getNumberOfColumns();
            const rows = data.getNumberOfRows();
            const theme = chartTheme();
            const extra = typeof entry.options === 'function' ? entry.options(theme, width, entry.type) : (entry.options || {});
            const areaFill = entry.type === 'line' && extra && extra.areaFill === true;
            const options = baseChartOptions(theme, width, entry.type, extra, animationFor(mode), { rows, columns });
            options.animation = animationFor(mode);

            if (entry.chart && entry.chartType !== entry.type) {
                try { entry.chart.clearChart(); } catch (e) { /* ignore */ }
                entry.chart = null;
            }
            if (!entry.chart) {
                entry.chart = createChart(google, entry.type, entry.area, areaFill);
                entry.chartType = entry.type;
            }
            entry.area.hidden = false;
            entry.area.classList.remove('is-fallback');
            if (entry.fallback) { entry.fallback.hidden = true; }
            if (mode === 'switch') {
                entry.area.classList.remove('is-switching');
                // Restart the short CSS fade cleanly without touching the chart SVG.
                void entry.area.offsetWidth;
                entry.area.classList.add('is-switching');
            }
            entry.chart.draw(data, options);
            entry.hasDrawn = true;
            entry.pendingTypeSwitch = false;
            if (entry.chartKey) { animatedKeys.add(entry.chartKey); }
        } catch (err) {
            if (seq !== entry.seq) { return; }
            entry.needsDraw = true; // allow a later redraw/retry after the network recovers
            entry.force = false;
            showFallback(entry, err);
        }
    }

    function asArrayFormats(value) {
        return Array.isArray(value) ? value.filter((f) => f && typeof f === 'object' && Number.isInteger(f.col) && typeof f.pattern === 'string') : [];
    }

    function prune() {
        entries.forEach((entry) => {
            if (!entry.area?.isConnected) {
                if (entry.chart) { try { entry.chart.clearChart(); } catch (e) { /* ignore */ } }
                if (entry.area && entry.area.__anaChartEntry === entry) { delete entry.area.__anaChartEntry; }
                entries.delete(entry);
            }
        });
    }

    /** Theme / sidebar driven redraws: force a redraw but never animate. */
    function redrawAll({ force = true } = {}) {
        prune();
        entries.forEach((entry) => {
            if (force) { entry.force = true; }
            drawEntry(entry, 'none');
        });
    }

    /** Visibility driven redraws (tab switch, disclosure opened): animate first display only. */
    function redrawVisible() {
        prune();
        entries.forEach((entry) => {
            if (entry.area?.isConnected && entry.area.offsetParent !== null) {
                drawEntry(entry, 'auto');
            } else if (entry.area) {
                entry.needsDraw = true;
            }
        });
    }

    /** Switch the visualization type of one chart without refetching or altering its data. */
    function setType(area, type) {
        if (!area) { return false; }
        const entry = area.__anaChartEntry;
        if (!entry || !entries.has(entry) || !type || entry.type === type) { return false; }
        entry.type = type;
        entry.pendingTypeSwitch = true;
        entry.needsDraw = true;
        entry.force = true;
        drawEntry(entry, 'auto');
        return true;
    }

    function register(config) {
        if (!config?.area) { return null; }
        if (config.area.__anaChartEntry) { entries.delete(config.area.__anaChartEntry); }
        const entry = {
            area: config.area,
            fallback: config.fallback || null,
            type: config.type || 'line',
            data: config.data || [],
            options: config.options || {},
            formats: config.formats || null,
            chartKey: config.chartKey || '',
            seq: 0,
            lastWidth: null,
            needsDraw: true,
            force: true,
            hasDrawn: false,
            pendingTypeSwitch: false,
            chart: null,
            chartType: null,
        };
        config.area.__anaChartEntry = entry;
        entries.add(entry);
        // Registration often happens while the panel is still being attached; wait one frame for layout.
        requestAnimationFrame(() => {
            if (!entries.has(entry)) { return; }
            if (!entry.area.isConnected) { entries.delete(entry); return; }
            observe(entry);
            drawEntry(entry, 'auto');
        });
        startWatchers();
        return entry;
    }

    function startWatchers() {
        if (started) { return; }
        started = true;
        ensureObserver();
        if (typeof MutationObserver !== 'undefined') {
            const mo = new MutationObserver((mutations) => {
                let theme = false;
                let sidebar = false;
                mutations.forEach((m) => {
                    if (m.attributeName === 'data-bs-theme' || m.attributeName === 'data-theme-pref') { theme = true; }
                    if (m.attributeName === 'data-sidebar') { sidebar = true; }
                });
                if (theme) {
                    clearTimeout(themeTimer);
                    themeTimer = setTimeout(() => redrawAll({ force: true }), 30);
                }
                if (sidebar) {
                    // Sidebar animates its width; redraw both after the first layout and after the transition.
                    clearTimeout(sidebarTimer);
                    sidebarTimer = setTimeout(() => redrawAll({ force: true }), 260);
                    requestAnimationFrame(() => redrawAll({ force: true }));
                }
            });
            mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme', 'data-theme-pref', 'data-sidebar'] });
            cleanups.push(() => mo.disconnect());
        }
        const onResize = () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => redrawAll({ force: true }), 140);
        };
        window.addEventListener('resize', onResize);
        cleanups.push(() => window.removeEventListener('resize', onResize));
        if (typeof document !== 'undefined' && document.fonts?.ready) {
            document.fonts.ready.then(() => {
                entries.forEach((entry) => drawEntry(entry, 'none'));
            }).catch(() => {});
        }
    }

    function dispose() {
        entries.forEach((entry) => {
            if (entry.chart) { try { entry.chart.clearChart(); } catch (e) { /* ignore */ } }
            if (entry.area && entry.area.__anaChartEntry === entry) { delete entry.area.__anaChartEntry; }
        });
        entries.clear();
        animatedKeys.clear();
        if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
        cleanups.splice(0).forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });
        clearTimeout(themeTimer); clearTimeout(sidebarTimer); clearTimeout(resizeTimer);
        started = false;
    }

    return { register, setType, redrawAll, redrawVisible, prune, dispose };
}
