/* Reports: pick a report, review it, export it as CSV. Which reports appear depends on the role (administrative reports are admin only). */
import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { badge, fmtPeso, emptyState, details } from '../../../core/ui.js';
import { downloadCsv } from '../../../core/csv.js';
import { openMenu } from '../../../core/actionMenu.js';
import { openModal } from '../../../core/modal.js';
import { maskId } from '../../../core/idMask.js';
import { listReports, runReport } from '../../../services/reportService.js';
import { TODAY } from '../../../mock/seed.js';
import '../../../core/tooltip.js';

const STATUS_COLS = new Set(['status', 'state']);

function rowKey(reportId, row, index) {
    // Stable-enough key for a report row snapshot (no real record IDs exist in report rows).
    return reportId + ':' + index + ':' + Object.values(row).join('|');
}

function setViewParam(value) {
    const u = new URL(location.href);
    if (value) { u.searchParams.set('view', value); } else { u.searchParams.delete('view'); }
    history.replaceState(null, '', u.pathname + u.search + u.hash);
}
function viewParam() { return new URLSearchParams(location.search).get('view'); }

function downloadBlob(filename, mime, content) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toXlsxHtml(headers, rows) {
    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const tr = (cells, tag) => '<tr>' + cells.map((c) => `<${tag}>${esc(c)}</${tag}>`).join('') + '</tr>';
    return '<html><head><meta charset="UTF-8"></head><body><table>' + tr(headers, 'th') + rows.map((r) => tr(r, 'td')).join('') + '</table></body></html>';
}

function safeName(value) {
    return String(value ?? '').trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'row';
}

function rowExportName(rep, row, index) {
    const label = row.tag || row.id || row.ref || row.assignment || row.name || row.equipment || row.employee || row.department || row.module || ('row-' + (index + 1));
    return `itams-${safeName(rep.id)}-${safeName(label)}`;
}

function exportRows(filenameBase, headers, rows, format) {
    if (format === 'excel') {
        downloadBlob(filenameBase + '.xls', 'application/vnd.ms-excel;charset=utf-8', toXlsxHtml(headers, rows));
        return;
    }
    downloadCsv(filenameBase + '.csv', headers, rows);
}

function actionGroup({ onView, onExportCsv, onExportExcel, subject }) {
    const name = subject ? ' for ' + subject : '';
    const viewBtn = h('button', { type: 'button', class: 'act act--neutral', 'aria-label': 'View' + name, 'data-tt-title': 'View', 'data-tt-desc': 'View the details for this row.', onclick: onView }, icon('eye', 16), h('span', { class: 'act__text', text: 'View' }));
    const exportBtn = h('button', { type: 'button', class: 'act act--neutral', 'aria-label': 'Export' + name, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-tt-title': 'Export', 'data-tt-desc': 'Download this row as CSV or Excel.' },
        icon('download', 16), h('span', { class: 'act__text', text: 'Export' }));
    exportBtn.addEventListener('click', () => openMenu(exportBtn, [
        { title: 'Export as Excel', icon: 'file-earmark-spreadsheet', tone: 'neutral', onClick: onExportExcel },
        { title: 'Export as CSV', icon: 'filetype-csv', tone: 'neutral', onClick: onExportCsv },
    ]));
    return h('span', { class: 'act-group', role: 'group', 'aria-label': 'Actions' + name }, viewBtn, exportBtn);
}

export async function mount(root) {
    const reports = await listReports();
    if (!reports.length) { root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No reports available', text: 'Your role has no reports.' }))); return; }
    const start = new URLSearchParams(location.search).get('report');
    let current = reports.some((r) => r.id === start) ? start : reports[0].id;
    // The picker and body frames are rendered by app/Views/pages/shared/reports/index.php.
    const picker = root.querySelector('[data-slot="picker"]');
    const body = root.querySelector('[data-slot="body"]');

    const paintPicker = () => picker.replaceChildren(...reports.map((r) => h('button', {
        type: 'button', class: 'report-card' + (r.id === current ? ' is-active' : ''), 'aria-pressed': String(r.id === current),
        onclick: () => {
            current = r.id;
            const u = new URL(location.href);
            u.searchParams.set('report', r.id);
            u.searchParams.delete('view');
            history.replaceState(null, '', u.pathname + u.search + u.hash);
            paintPicker();
            load();
        }
    },
        h('span', { class: 'report-card__title', text: r.title }), h('span', { class: 'report-card__sub', text: r.description }))));

    async function load() {
        const rep = await runReport(current);
        const rowIx = new Map(rep.rows.map((r, i) => [r, i])); // report rows are a snapshot without ids: position in this run is their identity
        const columns = rep.columns.map((c) => ({
            key: c.key, label: c.label, value: (r) => r[c.key], className: c.kind === 'num' || c.kind === 'money' ? 'nowrap num' : 'nowrap',
            render: (r) => (c.kind === 'money' ? (r[c.key] === '' ? '—' : fmtPeso(r[c.key])) : STATUS_COLS.has(c.key) && r[c.key] ? badge(String(r[c.key])) : (r[c.key] === '' || r[c.key] === undefined ? '—' : String(r[c.key]))),
            csvValue: (r) => r[c.key],
        }));
        columns.push({
            key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (r) => {
                const index = rowIx.get(r);
                const key = rowKey(rep.id, r, index);
                const masked = maskId(key);
                const subject = rep.title + ' row ' + (index + 1);
                const headers = rep.columns.map((c) => c.label);
                const values = [rep.columns.map((c) => { const v = r[c.key]; return v === undefined || v === null ? '' : v; })];
                const fileName = rowExportName(rep, r, index);
                return actionGroup({
                    subject,
                    onView: () => openRow(rep, r, index, masked),
                    onExportCsv: () => exportRows(fileName, headers, values, 'csv'),
                    onExportExcel: () => exportRows(fileName, headers, values, 'excel'),
                });
            }
        });
        const table = dataTable({ entity: rep.title.toLowerCase(), rows: rep.rows, columns, selection: { id: (r) => rowIx.get(r), singular: 'row', describe: (r) => 'row ' + (rowIx.get(r) + 1) }, csvName: `itams-${rep.id}-${TODAY}.csv`, searchPlaceholder: 'Search this report…', searchText: (r) => Object.values(r).join(' '), pageSize: 12, defaultSort: null });
        body.replaceChildren(h('section', { class: 'panel tx-table', 'aria-label': rep.title }, table.el));

        // Deep link: open a viewed row (?report=<id>&view=<maskedRowKey>).
        const wanted = viewParam();
        if (wanted) {
            const match = rep.rows.find((r, i) => maskId(rowKey(rep.id, r, i)) === wanted);
            if (match !== undefined) { openRow(rep, match, rep.rows.indexOf(match), wanted); }
        }
    }

    async function openRow(rep, row, index, masked) {
        setViewParam(masked);
        const pairs = rep.columns.map((c) => {
            const v = row[c.key];
            const shown = c.kind === 'money' ? (v === '' || v === undefined ? '—' : fmtPeso(v)) : (v === '' || v === undefined ? '—' : String(v));
            return [c.label, shown];
        });
        const m = openModal({ title: rep.title, size: 'md', icon: 'file-earmark-text', body: details(pairs) });
        await m.closed;
        if (viewParam() === masked) { setViewParam(null); }
    }

    paintPicker();
    await load();
}
