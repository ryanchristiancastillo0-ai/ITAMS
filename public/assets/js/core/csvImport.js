/*
 * CSV import dialog. Reads a CSV file, checks every row, previews which rows are ready and why others are not,
 * then creates the valid rows one at a time through the page's existing create function (so the same server rules,
 * validation, permissions and audit trail apply). Rows with errors are skipped; existing records are never overwritten.
 */
import { h } from './dom.js';
import { icon } from './icons.js';
import { openModal } from './modal.js';
import { downloadCsv } from './csv.js';
import { toast } from './toast.js';

/** Parses RFC 4180-style CSV text (quoted fields, escaped quotes, CRLF/LF, UTF-8 BOM). Blank records are skipped. */
export function parseCsv(text) {
    const src = String(text ?? '').replace(/^\uFEFF/, '');
    const records = [];
    let row = [], field = '', quoted = false;
    const endRow = () => { row.push(field); field = ''; records.push(row); row = []; };
    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (quoted) {
            if (ch === '"') {
                if (src[i + 1] === '"') { field += '"'; i++; } else { quoted = false; }
            } else { field += ch; }
        } else if (ch === '"') {
            quoted = true;
        } else if (ch === ',') {
            row.push(field); field = '';
        } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && src[i + 1] === '\n') { i++; }
            endRow();
        } else {
            field += ch;
        }
    }
    if (field !== '' || row.length > 0) { endRow(); }

    const filled = [];
    records.forEach((cells, i) => { if (cells.some((c) => String(c).trim() !== '')) { filled.push({ cells, n: i + 1 }); } });
    if (!filled.length) { return { headers: [], rows: [], rowNumbers: [] }; }
    const headers = filled[0].cells.map((c) => String(c).trim());
    const data = filled.slice(1);
    return { headers, rows: data.map((d) => d.cells.map((c) => String(c))), rowNumbers: data.map((d) => d.n) };
}

function errorText(e) {
    if (e && e.fields && typeof e.fields === 'object') {
        const parts = Object.values(e.fields).filter(Boolean);
        if (parts.length) { return parts.join(' '); }
    }
    return (e && e.message) || 'This row could not be imported.';
}

function statusPill(text) {
    return h('span', { class: 'badge-status badge-status--success' }, h('span', { class: 'badge-status__dot', 'aria-hidden': 'true' }), text);
}

/**
 * config: {
 *   entity, singular, templateName,
 *   columns: [{ key, label, required?, example?, hint? }],
 *   mapRow: async (values, { row, seen }) => ({ payload, label })  (throw an Error with the row problem),
 *   create: async (payload) => any                                  (the page's existing create/save function),
 *   onImported?: async () => void                                   (refresh the table/KPIs)
 * }
 */
export function openCsvImport(config) {
    const { entity, singular, columns, mapRow, create, onImported } = config;
    const templateName = config.templateName || `itams-${entity}-template.csv`;
    let entries = [];
    let busy = false, finished = false;

    const banner = h('div', { class: 'form-banner', role: 'alert', hidden: true });
    const setBanner = (msg) => { banner.textContent = msg || ''; banner.hidden = !msg; };

    const templateBtn = h('button', {
        type: 'button', class: 'btn btn-light btn-sm dt-import__template',
        onclick: () => downloadCsv(templateName, columns.map((c) => c.label), []),
    }, icon('download', 14), 'Download template');

    const columnList = h('ul', { class: 'imp-columns' }, columns.map((c) => h('li', {},
        h('span', { class: 'strong', text: c.label }),
        c.required ? h('span', { class: 'imp-req', text: ' *' }) : null,
        c.example ? h('span', { class: 'imp-example', text: ' — e.g. ' + c.example }) : null,
        c.hint ? h('span', { class: 'imp-hint', text: ' (' + c.hint + ')' }) : null)));

    const fileInput = h('input', { type: 'file', class: 'form-control', id: 'imp-file', accept: '.csv,text/csv' });
    const summary = h('p', { class: 'imp-summary', hidden: true });
    const previewBody = h('tbody');
    const previewTable = h('table', { class: 'table table-itams imp-table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Row' }), h('th', { scope: 'col', text: 'Record' }), h('th', { scope: 'col', text: 'Status' }))),
        previewBody);
    const preview = h('div', { class: 'imp-preview', hidden: true }, summary, h('div', { class: 'imp-preview__scroll' }, previewTable));

    const body = h('div', { class: 'imp-body' },
        h('p', { class: 'text-muted mb-0', text: `Add new ${entity} from a CSV file. Existing records are never overwritten. Rows with errors are skipped; valid rows go through the same validation and permissions as the Add form.` }),
        h('div', { class: 'imp-template' }, templateBtn, h('span', { class: 'imp-note', text: 'Use the template headers so columns match exactly.' })),
        columnList,
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'imp-file', text: 'CSV file' }), fileInput),
        banner,
        preview);

    const cancelBtn = h('button', { type: 'button', class: 'btn btn-light', text: 'Cancel' });
    const importBtn = h('button', { type: 'button', class: 'btn btn-primary', hidden: true });
    const m = openModal({ title: `Import ${entity} from CSV`, body, actions: [cancelBtn, importBtn], size: 'lg' });
    cancelBtn.addEventListener('click', () => m.close(null));

    const ready = () => entries.filter((e) => !e.done && !e.error);
    function updateAction() {
        if (finished) { importBtn.hidden = true; return; }
        const n = ready().length;
        importBtn.hidden = entries.length === 0;
        importBtn.disabled = busy || n === 0;
        importBtn.textContent = n ? `Import ${n} row${n === 1 ? '' : 's'}` : 'Import';
    }

    function rowLabel(values, rowNumber) {
        const bits = columns.map((c) => values[c.key]).filter(Boolean).slice(0, 2).join(' · ');
        return bits ? bits.slice(0, 80) : `Row ${rowNumber}`;
    }

    function paintRows() {
        previewBody.replaceChildren(...entries.map((e) => h('tr', { class: e.error && !e.done ? 'imp-row--error' : '' },
            h('td', { class: 'nowrap mono', text: String(e.row) }),
            h('td', { class: 'imp-preview__label', text: e.label }),
            h('td', { class: 'imp-preview__status' }, e.done ? statusPill('Imported') : e.error ? h('span', { class: 'imp-error', text: e.error }) : statusPill('Ready')))));
    }

    function renderPreview() {
        const valid = ready().length, bad = entries.length - valid;
        summary.hidden = false;
        summary.textContent = `${entries.length} data row${entries.length === 1 ? '' : 's'} read: ${valid} ready to import` + (bad ? `, ${bad} with errors that will be skipped.` : '.');
        paintRows();
        preview.hidden = false;
        updateAction();
    }

    fileInput.addEventListener('change', async () => {
        if (busy) { return; }
        setBanner('');
        entries = [];
        preview.hidden = true;
        summary.hidden = true;
        previewBody.replaceChildren();
        updateAction();

        const file = fileInput.files && fileInput.files[0];
        if (!file) { return; }
        if (file.size > 5 * 1024 * 1024) { setBanner('That file is larger than 5 MB. Split it into smaller files and try again.'); return; }

        let parsed;
        try { parsed = parseCsv(await file.text()); } catch (e) { setBanner('The file could not be read. Save it as CSV and try again.'); return; }
        if (!parsed.headers.length || !parsed.rows.length) { setBanner('The file has no data rows to import. Download the template, add rows under the header, and try again.'); return; }

        const index = {};
        const missing = [];
        for (const col of columns) {
            const at = parsed.headers.findIndex((x) => x.toLowerCase() === col.label.toLowerCase());
            index[col.key] = at;
            if (at < 0 && col.required) { missing.push(col.label); }
        }
        if (missing.length) {
            setBanner(`The CSV header is missing required column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. Download the template to get the exact headers.`);
            return;
        }

        m.setBusy(true);
        const seen = new Map();
        try {
            for (let i = 0; i < parsed.rows.length; i++) {
                const raw = parsed.rows[i];
                const rowNumber = parsed.rowNumbers[i];
                const values = {};
                for (const col of columns) {
                    const at = index[col.key];
                    values[col.key] = at >= 0 ? String(raw[at] ?? '').trim() : '';
                }
                const label = rowLabel(values, rowNumber);
                const absent = columns.filter((c) => c.required && !values[c.key]).map((c) => c.label);
                if (absent.length) {
                    entries.push({ row: rowNumber, label, payload: null, error: absent.join(', ') + (absent.length > 1 ? ' are required.' : ' is required.') });
                    continue;
                }
                try {
                    const mapped = await mapRow(values, { row: rowNumber, seen });
                    if (!mapped || mapped.payload === undefined) { throw new Error('This row could not be read.'); }
                    entries.push({ row: rowNumber, label: mapped.label || label, payload: mapped.payload, error: '' });
                } catch (e) {
                    entries.push({ row: rowNumber, label, payload: null, error: errorText(e) });
                }
            }
        } finally {
            m.setBusy(false);
        }
        renderPreview();
    });

    importBtn.addEventListener('click', async () => {
        if (busy || finished) { return; }
        const todo = ready();
        if (!todo.length) { return; }
        busy = true;
        m.setBusy(true);
        importBtn.disabled = true;
        const failed = new Map();
        let created = 0;
        for (const item of todo) {
            try {
                await create(item.payload);
                item.done = true;
                created++;
            } catch (e) {
                failed.set(item.row, errorText(e));
            }
        }
        for (const item of entries) {
            if (failed.has(item.row)) { item.error = failed.get(item.row); item.payload = null; }
        }
        if (created && typeof onImported === 'function') {
            try { await onImported(); } catch (e) { /* the result below still reports what was created */ }
        }
        busy = false; finished = true;
        m.setBusy(false);
        fileInput.disabled = true;
        importBtn.hidden = true;
        cancelBtn.textContent = 'Close';
        const bad = entries.filter((e) => !e.done && e.error).length;
        summary.hidden = false;
        summary.textContent = `Imported ${created} of ${entries.length} row${entries.length === 1 ? '' : 's'}.` + (bad ? ` ${bad} could not be imported — the reason is shown on each row.` : '');
        paintRows();
        preview.hidden = false;
        preview.scrollIntoView({ block: 'nearest' });
        const failedCount = failed.size;
        if (created && failedCount) { toast(`Imported ${created} ${created === 1 ? singular : entity}; ${failedCount} row${failedCount === 1 ? '' : 's'} failed.`, 'danger'); }
        else if (created) { toast(`Imported ${created} ${created === 1 ? singular : entity} from CSV.`); }
        else { toast(`No rows were imported. ${failedCount} row${failedCount === 1 ? '' : 's'} failed.`, 'danger'); }
    });

    return m;
}
