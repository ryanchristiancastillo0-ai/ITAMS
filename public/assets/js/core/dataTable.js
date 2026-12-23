import { h, debounce } from './dom.js';
import { icon } from './icons.js';
import { selectMenu } from './selectMenu.js';
import { emptyState } from './ui.js';
import { downloadCsv } from './csv.js';
import { downloadXlsx } from './xlsx.js';
import { openCsvImport } from './csvImport.js';
import { toast } from './toast.js';
import { TableSelection, checkbox, countLabel } from './tableSelection.js';
import { reviewBulkAction, reportResult } from './bulkActions.js';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
function compare(a, b) {
    const ae = a === null || a === undefined || a === '', be = b === null || b === undefined || b === '';
    if (ae || be) { return ae === be ? 0 : (ae ? 1 : -1); }
    return typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b));
}

/**
 * Searchable, filterable, sortable, paginated table with CSV and Excel export (all matching rows, not just the page).
 * Becomes a stack of cards on narrow screens (see data.css).
 *
 * columns: [{ key, label, value(row), render(row)?, csvValue(row)?, sortable=true, csv=true, hidden=false (export only), className? }]
 * filters: [{ key, label, options:[value...], get(row) }]   (get may return an array: the row matches if it contains the chosen value)
 * selection (optional, opt-in per table): adds a checkbox column, Select All, selection across pages and a bulk-action bar.
 *   { id(row) permanent id, describe(row) short name for labels/previews, singular?, selectable?(row), exportSelected=true,
 *     actions: [bulk action objects, see core/bulkActions.js] }
 * importCsv (optional, opt-in per table): adds an Import CSV button; see core/csvImport.js for the config shape.
 */
export function dataTable({ columns, rows: initialRows, filters = [], searchText, searchPlaceholder = 'Search', defaultSort = null, pageSize = 10, initialQuery, csvName, entity = 'records', emptyTitle = 'Nothing here yet', emptyText = '', selection = null, importCsv = null }) {
    let rows = initialRows;
    const visible = columns.filter((c) => !c.hidden);
    const sortable = visible.filter((c) => c.sortable !== false);
    // ---- State seeded from the URL, real-system deep links: ?q=&<filterKey>=&sort=<key:dir>&page= ----
    // Unknown/invalid values are ignored so a hand-edited URL can never crash the table.
    const url = new URLSearchParams(location.search);
    const urlValue = (f) => { const v = url.get(f.key); return f.options.includes(v) ? v : ''; };
    const urlSort = (() => {
        const [key, dir] = (url.get('sort') || ':').split(':');
        return sortable.some((c) => c.key === key) && (dir === 'asc' || dir === 'desc') ? { key, dir } : null;
    })();
    const state = {
        q: initialQuery !== undefined ? initialQuery : (url.get('q') || ''),
        f: Object.fromEntries(filters.map((f) => [f.key, urlValue(f)])),
        sort: urlSort || (defaultSort ? { ...defaultSort } : null),
        page: Math.max(1, parseInt(url.get('page'), 10) || 1),
    };
    // Record-action columns (key "actions") share one compact, right-aligned layout (css/actions.css).
    const colClass = (c) => ((c.className || '') + (c.key === 'actions' ? ' col-actions' : '')).trim();

    // ---- Toolbar ----
    const search = h('input', { type: 'search', class: 'dt-search__input', placeholder: searchPlaceholder, 'aria-label': searchPlaceholder, autocomplete: 'off', spellcheck: 'false', value: state.q });
    search.addEventListener('input', debounce(() => { if (search.value !== state.q) { filtersChanged(); } state.q = search.value; state.page = 1; render(); }, 120));
    const menus = filters.map((f) => selectMenu({
        label: f.label, value: state.f[f.key],
        options: [{ value: '', label: 'All' }, ...f.options.map((o) => ({ value: o, label: o }))],
        onChange: (v) => { if (state.f[f.key] !== v) { filtersChanged(); } state.f[f.key] = v; state.page = 1; render(); },
    }));
    const sortMenu = selectMenu({
        label: 'Sort', className: 'dt-sortmenu', value: state.sort ? state.sort.key + ':' + state.sort.dir : '',
        options: sortable.flatMap((c) => [{ value: c.key + ':asc', label: c.label + ' (A–Z)' }, { value: c.key + ':desc', label: c.label + ' (Z–A)' }]),
        onChange: (v) => { const [key, dir] = v.split(':'); state.sort = { key, dir }; render(); },
    });
    const resetBtn = h('button', { type: 'button', class: 'btn btn-link dt-reset', onclick: reset }, 'Reset filters');
    const importBtn = importCsv ? h('button', { type: 'button', class: 'btn btn-light dt-import', onclick: () => openCsvImport(importCsv) }, icon('upload', 16), h('span', { text: 'Import CSV' })) : null;
    const excelBtn = h('button', { type: 'button', class: 'btn btn-light dt-export', onclick: exportExcel }, icon('download', 16), h('span', { text: 'Export Excel' }));
    const exportBtn = h('button', { type: 'button', class: 'btn btn-light dt-export', onclick: exportCsv }, icon('download', 16), h('span', { text: 'Export CSV' }));
    const toolbar = h('div', { class: 'dt-toolbar' },
        h('div', { class: 'dt-search' }, icon('search', 16, 'dt-search__icon'), search),
        h('div', { class: 'dt-filters' }, menus.map((m) => m.el), sortMenu.el, resetBtn),
        h('div', { class: 'dt-actions' }, importBtn, excelBtn, exportBtn));

    // ---- Table ----
    const thead = h('thead');
    const tbody = h('tbody');
    const table = h('table', { class: 'table table-itams dt-table' }, thead, tbody);
    const wrap = h('div', { class: 'table-wrap' }, table);
    const empty = h('div', { class: 'dt-empty', hidden: true });
    const status = h('p', { class: 'dt-status', 'aria-live': 'polite' });
    const pager = h('nav', { class: 'dt-pager', 'aria-label': 'Pagination' });
    let lastCount = 0, pageRows = [], matching = [], sel = null, busy = false, bar = null, mobileAll = null, live = null;
    const sid = selection ? (r) => String(selection.id(r)) : null;
    const noun1 = selection ? (selection.singular || entity.replace(/ies$/, 'y').replace(/s$/, '')) : '';
    const root = h('div', { class: 'dt' }, toolbar, wrap, empty, h('div', { class: 'dt-foot' }, status, pager));
    if (selection) { setupSelection(); }

    function filtered() {
        const q = state.q.trim().toLowerCase();
        let out = rows.filter((r) => filters.every((f) => { const want = state.f[f.key]; if (!want) { return true; } const v = f.get(r); return Array.isArray(v) ? v.includes(want) : v === want; }) && (!q || searchText(r).toLowerCase().includes(q)));
        if (state.sort) {
            const col = columns.find((c) => c.key === state.sort.key), dir = state.sort.dir === 'desc' ? -1 : 1;
            out = out.slice().sort((a, b) => compare(col.value(a), col.value(b)) * dir);
        }
        return out;
    }
    const isFiltered = () => Boolean(state.q.trim()) || Object.values(state.f).some(Boolean);

    function reset() {
        filtersChanged();
        state.q = ''; search.value = ''; state.page = 1;
        filters.forEach((f, i) => { state.f[f.key] = ''; menus[i].set(''); });
        render(); search.focus();
    }

    // ---- URL sync: write the current search/filter/sort/page back as query params ----
    // replaceState keeps one canonical URL per view (no history spam); empty/default values are omitted.
    // Preserves unknown params (e.g. a modal ?view= deep link) by only managing table-owned keys.
    let lastHref = null;
    function syncUrl() {
        const p = new URLSearchParams(location.search);
        ['q', 'sort', 'page', ...filters.map((f) => f.key)].forEach((k) => p.delete(k));
        const q = state.q.trim();
        if (q) { p.set('q', q); }
        filters.forEach((f) => { if (state.f[f.key]) { p.set(f.key, state.f[f.key]); } });
        if (state.sort && (!defaultSort || defaultSort.key !== state.sort.key || defaultSort.dir !== state.sort.dir)) { p.set('sort', state.sort.key + ':' + state.sort.dir); }
        if (state.page > 1) { p.set('page', String(state.page)); }
        const qs = p.toString();
        const href = location.pathname + (qs ? '?' + qs : '') + location.hash;
        if (href !== lastHref) { lastHref = href; history.replaceState(null, '', href); }
    }

    function setSort(key) {
        state.sort = state.sort && state.sort.key === key && state.sort.dir === 'asc' ? { key, dir: 'desc' } : { key, dir: 'asc' };
        sortMenu.set(state.sort.key + ':' + state.sort.dir); render();
    }

    function renderHead() {
        thead.replaceChildren(h('tr', {}, sel ? h('th', { scope: 'col', class: 'dt-select' }, sel.master.el) : null, visible.map((c) => {
            const active = state.sort && state.sort.key === c.key;
            const th = h('th', { scope: 'col', class: colClass(c) });
            if (c.sortable === false) { th.textContent = c.label; return th; }
            th.setAttribute('aria-sort', active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
            th.append(h('button', { type: 'button', class: 'dt-sort' + (active ? ' is-active' : ''), onclick: () => setSort(c.key) },
                h('span', { text: c.label }), icon(active ? (state.sort.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'chevrons-up-down', 12, 'dt-sort__icon')));
            return th;
        })));
    }

    function renderPager(total, pages, start, shown) {
        const from = total ? start + 1 : 0;
        status.textContent = total ? `Showing ${from}–${start + shown} of ${total} ${entity}` : `0 ${entity}`;
        const nums = [];
        for (let p = 1; p <= pages; p++) { if (p === 1 || p === pages || Math.abs(p - state.page) <= 1) { nums.push(p); } else if (nums[nums.length - 1] !== '…') { nums.push('…'); } }
        const go = (p) => { state.page = p; render(); wrap.scrollIntoView({ block: 'nearest' }); };
        pager.replaceChildren(...(pages <= 1 ? [] : [
            h('button', { type: 'button', class: 'dt-page', 'aria-label': 'Previous page', disabled: state.page === 1, onclick: () => go(state.page - 1) }, icon('chevron-left', 16)),
            ...nums.map((n) => n === '…' ? h('span', { class: 'dt-ellipsis', 'aria-hidden': 'true', text: '…' })
                : h('button', { type: 'button', class: 'dt-page' + (n === state.page ? ' is-current' : ''), 'aria-label': 'Page ' + n, 'aria-current': n === state.page ? 'page' : null, onclick: () => go(n), text: String(n) })),
            h('button', { type: 'button', class: 'dt-page', 'aria-label': 'Next page', disabled: state.page === pages, onclick: () => go(state.page + 1) }, icon('chevron-right', 16)),
        ]));
    }

    function render() {
        const list = filtered();
        const pages = Math.max(1, Math.ceil(list.length / pageSize));
        state.page = Math.min(state.page, pages);
        const start = (state.page - 1) * pageSize;
        const slice = list.slice(start, start + pageSize);
        renderHead();
        matching = list; pageRows = slice;
        tbody.replaceChildren(...slice.map((r) => h('tr', { class: sel && sel.isSelected(sid(r)) ? 'is-selected' : '', 'data-id': sel ? sid(r) : null }, sel ? selectCell(r) : null, visible.map((c) => {
            const td = h('td', { 'data-label': c.label, class: colClass(c) });
            const content = c.render ? c.render(r) : c.value(r);
            td.append(content === null || content === undefined || content === '' ? '—' : content);
            return td;
        }))));
        wrap.hidden = list.length === 0;
        empty.hidden = list.length !== 0;
        if (!list.length) {
            empty.replaceChildren(rows.length === 0
                ? emptyState({ title: emptyTitle, text: emptyText, icon: 'inbox' })
                : emptyState({ title: 'No matching ' + entity, text: 'Try a different search or clear the filters.', icon: 'search', action: h('button', { type: 'button', class: 'btn btn-light', onclick: reset }, 'Reset filters') }));
        }
        resetBtn.hidden = !isFiltered();
        exportBtn.disabled = list.length === 0;
        excelBtn.disabled = list.length === 0;
        renderPager(list.length, pages, start, slice.length);
        syncUrl();
        if (sel) { mobileAll.hidden = list.length === 0; sel.updateMasterCheckbox(); sel.updateToolbar(); }
    }

    function exportCsv() {
        const list = filtered();
        if (!list.length) { return; }
        const cols = columns.filter((c) => c.csv !== false);
        downloadCsv(csvName, cols.map((c) => c.label), list.map((r) => cols.map((c) => (c.csvValue ? c.csvValue(r) : c.value(r)))));
        toast(`Exported ${list.length} ${entity} to CSV.`);
    }

    function exportExcel() {
        const list = filtered();
        if (!list.length) { return; }
        const cols = columns.filter((c) => c.csv !== false);
        const base = csvName ? csvName.replace(/\.csv$/i, '') : `itams-${entity}`;
        const sheet = entity.charAt(0).toUpperCase() + entity.slice(1);
        downloadXlsx(base + '.xlsx', cols.map((c) => c.label), list.map((r) => cols.map((c) => (c.csvValue ? c.csvValue(r) : c.value(r)))), sheet);
        toast(`Exported ${list.length} ${entity} to Excel.`);
    }

    // ---- Selection (only when `selection` is given) ----
    function selectCell(r) {
        const id = sid(r), cb = checkbox({ label: 'Select ' + noun1 + ' ' + selection.describe(r), id });
        cb.input.checked = sel.isSelected(id);
        cb.input.disabled = Boolean(selection.selectable) && !selection.selectable(r);
        return h('td', { class: 'dt-select' }, cb.el, h('span', { class: 'dt-select__txt', 'aria-hidden': 'true', text: 'Select' }));
    }
    function announce(text) { if (live) { live.textContent = ''; setTimeout(() => { live.textContent = text; }, 30); } }
    function filtersChanged() {
        if (sel && sel.getSelectedCount()) { sel.clearSelection(); toast('Selection cleared because the search or filters changed.'); }
    }
    function syncRows(s) {
        tbody.querySelectorAll('tr[data-id]').forEach((tr) => {
            const on = sel.isSelected(tr.dataset.id);
            tr.classList.toggle('is-selected', on);
            const cb = tr.querySelector('input.dt-check'); if (cb) { cb.checked = on; }
        });
        if (s.count !== lastCount) { announce(s.count ? countLabel(s.count, entity) : 'Selection cleared'); lastCount = s.count; }
    }
    function setupSelection() {
        selection.describe = selection.describe || ((r) => String(selection.id(r)));
        const masterLabel = 'Select all ' + entity + ' on this page';
        const master = checkbox({ label: masterLabel }), mobile = checkbox({ label: masterLabel });
        live = h('div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
        mobileAll = h('label', { class: 'dt-selectall' }, mobile.el, h('span', { text: 'Select all on this page' }));
        const count = h('strong', { class: 'dt-bulk__count' });
        const note = h('span', { class: 'dt-bulk__note' });
        const more = h('button', { type: 'button', class: 'btn btn-link dt-bulk__link', onclick: () => sel.selectAllMatching() });
        const buttons = [];
        (selection.actions || []).forEach((a) => buttons.push(h('button', { type: 'button', class: 'btn btn-light btn-sm' + (a.tone === 'danger' ? ' dt-bulk__danger' : ''), 'data-action': a.key, onclick: () => runBulk(a), text: a.label })));
        if (selection.exportSelected !== false) { buttons.push(h('button', { type: 'button', class: 'btn btn-light btn-sm', onclick: exportSelected }, icon('download', 14), 'Export selected')); }
        buttons.push(h('button', { type: 'button', class: 'btn btn-link btn-sm dt-bulk__clear', onclick: () => sel.clearSelection() }, 'Clear selection'));
        bar = h('div', { class: 'dt-bulk', role: 'region', 'aria-label': 'Bulk actions for selected ' + entity, hidden: true },
            h('div', { class: 'dt-bulk__info' }, count, note, more), h('div', { class: 'dt-bulk__actions' }, buttons));
        root.prepend(live);
        toolbar.after(bar, mobileAll);
        sel = new TableSelection({
            rowId: selection.id, selectable: selection.selectable || (() => true),
            getRows: () => rows, getMatching: () => matching, getPage: () => pageRows, onChange: syncRows,
        });
        sel.master = master;
        sel.initialize({
            masters: [master.input, mobile.input], bar,
            render(s) {
                count.textContent = countLabel(s.count, entity);
                const pageAll = s.master === 'all' && s.matchingEligible > s.pageEligible && !s.allMatching;
                note.textContent = s.allMatching ? 'All ' + s.matchingEligible + ' matching ' + entity + ' are selected.' : pageAll ? 'All ' + s.pageSelected + ' ' + entity + ' on this page are selected.' : '';
                more.hidden = !pageAll; more.textContent = 'Select all ' + s.matchingEligible + ' matching ' + entity;
                buttons.forEach((b) => { b.disabled = busy; });
            },
        });
        [master.input, mobile.input].forEach((m) => m.addEventListener('change', () => (m.checked ? sel.selectCurrentPage() : sel.deselectCurrentPage())));
        tbody.addEventListener('mousedown', (e) => { if (e.shiftKey && e.target.closest('.dt-check-hit')) { e.preventDefault(); } });
        tbody.addEventListener('click', (e) => {
            const cb = e.target.closest('input.dt-check');
            if (!cb) { return; }
            e.stopPropagation(); // never trigger a row link / action
            const id = cb.dataset.id;
            if (e.shiftKey && sel.anchor && sel.anchor !== id && sel.selectRange(sel.anchor, id, cb.checked)) { return; }
            sel.toggleRow(id, cb.checked);
        });
    }
    function exportSelected() {
        const ids = new Set(sel.getSelectedIds());
        const list = filtered().filter((r) => ids.has(sid(r)));
        if (!list.length) { return; }
        const cols = columns.filter((c) => c.csv !== false);
        downloadCsv((csvName || 'export.csv').replace(/\.csv$/, '') + '-selected.csv', cols.map((c) => c.label), list.map((r) => cols.map((c) => (c.csvValue ? c.csvValue(r) : c.value(r)))));
        toast(`Exported ${list.length} selected ${list.length === 1 ? noun1 : entity} to CSV.`);
    }
    async function runBulk(action) {
        if (busy) { return; }
        busy = true; sel.updateToolbar();
        try {
            const { eligible, ineligible } = sel.validateBulkAction(action);
            const result = await reviewBulkAction({
                action, eligible, ineligible, entity, describe: selection.describe, id: selection.id,
                recheck: (els) => { const byId = new Map(rows.map((r) => [sid(r), r])); return sel.validateBulkAction(action, els.map((r) => byId.get(sid(r))).filter(Boolean)); },
            });
            let outcome = result;
            if (result && result.proceed) { outcome = await action.open(result.proceed); } // actions that continue in their own dialog (e.g. issue supplies)
            if (outcome) {
                sel.deselectMany(outcome.done || []);
                if (!outcome.silent) { reportResult(action, outcome, entity); }
            }
        } catch (e) { toast((e && e.message) || 'The action could not be completed.', 'danger'); } finally { busy = false; sel.reconcile(); }
    }

    render();
    return {
        el: root,
        setRows(next) { rows = next; render(); if (sel && sel.reconcile()) { announce('Selection updated: some records are no longer available.'); } },
        selection: sel,
    };
}
