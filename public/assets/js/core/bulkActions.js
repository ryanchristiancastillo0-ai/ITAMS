import { h } from './dom.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';

/*
 * Bulk-action review flow and helpers.
 *
 * An action is: { key, label, tone?: 'danger', eligibility(row) -> null | 'reason', title(n), message, confirmLabel,
 *                 run(rows) -> Promise<{ done: [id], failed: [{ id, label, reason }] }> }
 * `run` receives ONLY the eligible rows. Each service call re-validates the record inside its own transaction,
 * so a stale status shown in the table can never be processed.
 */

const PREVIEW = 5;
const noun = (n, one, many) => (n === 1 ? one : many);

/** Run fn(row) for each row one at a time (no overlapping writes) and collect per-record outcomes. */
export async function runEach(rows, fn, { id, label }) {
    const done = [], failed = [];
    for (const row of rows) {
        try { await fn(row); done.push(id(row)); } catch (e) { failed.push({ id: id(row), label: label(row), reason: (e && e.message) || 'Could not be processed.' }); }
    }
    return { done, failed };
}

function list(items, render, openByDefault = false, summary = '') {
    const shown = items.slice(0, PREVIEW), rest = items.slice(PREVIEW);
    const ul = h('ul', { class: 'bulk-list' }, shown.map(render));
    if (!rest.length) { return ul; }
    const more = h('ul', { class: 'bulk-list' }, rest.map(render));
    return h('div', {}, ul, h('details', { class: 'bulk-more', open: openByDefault }, h('summary', { text: summary || 'Show ' + rest.length + ' more' }), more));
}

/**
 * Review → confirm → run. Resolves { done, failed } or null if cancelled / nothing could be processed.
 * Never processes an ineligible record and never reports one as processed.
 */
export async function reviewBulkAction({ action, eligible, ineligible, entity, describe, id, recheck }) {
    const total = eligible.length + ineligible.length;
    const body = h('div', { class: 'bulk-review' });
    body.append(h('p', { class: 'modal-sheet__message', text: typeof action.message === 'function' ? action.message(eligible.length) : (action.message || '') }));
    if (ineligible.length) {
        body.append(h('p', { class: 'bulk-review__summary strong', role: 'status', text: eligible.length + ' of ' + total + ' selected ' + entity + ' ' + noun(eligible.length, 'is', 'are') + ' eligible. ' + ineligible.length + ' will be skipped:' }),
            list(ineligible, (x) => h('li', {}, h('span', { class: 'strong', text: describe(x.row) }), h('span', { class: 'bulk-list__why', text: ' — ' + x.reason })), true, 'Show ' + Math.max(0, ineligible.length - PREVIEW) + ' more skipped'));
    }
    if (eligible.length) {
        body.append(h('p', { class: 'bulk-review__label', text: (ineligible.length ? 'Will be processed' : 'Affected') + ' (' + eligible.length + ')' }),
            list(eligible, (r) => h('li', {}, describe(r)), false, 'Show ' + Math.max(0, eligible.length - PREVIEW) + ' more'));
    }
    const cancel = h('button', { type: 'button', class: 'btn btn-light', text: eligible.length ? 'Cancel' : 'Close' });
    const ok = eligible.length ? h('button', { type: 'button', class: 'btn ' + (action.tone === 'danger' ? 'btn-danger' : 'btn-primary'), text: action.confirmLabel || action.label }) : null;
    const title = eligible.length ? action.title(eligible.length) : action.label + ': nothing can be processed';
    const m = openModal({ title, body, actions: [cancel, ok], size: 'sm' });
    cancel.addEventListener('click', () => m.close(null));
    if (!ok) { await m.closed; return null; }

    let result = null;
    ok.addEventListener('click', async () => {
        // Revalidate against the latest data at the moment of confirmation (guards against stale rows).
        let rows = eligible;
        if (recheck) {
            const fresh = recheck(eligible);
            rows = fresh.eligible;
            if (!rows.length) { m.close(null); toast('These records changed and can no longer be processed. Review the selection and try again.', 'danger'); return; }
        }
        if (action.open) { result = { proceed: rows }; m.close(true); return; } // continues in the action's own dialog
        m.setBusy(true); ok.textContent = 'Working…';
        try { result = await action.run(rows); } catch (e) { result = { done: [], failed: rows.map((r) => ({ id: id(r), label: describe(r), reason: (e && e.message) || 'Could not be processed.' })) }; }
        m.setBusy(false); m.close(true);
    });
    await m.closed;
    return result;
}

/** Report what actually happened. Failed records are listed; successful ones are never mixed in. */
export function reportResult(action, result, entity, describeById) {
    if (!result) { return; }
    const { done, failed } = result;
    if (!failed.length) { toast(done.length + ' ' + noun(done.length, entity.replace(/s$/, ''), entity) + ' ' + (action.pastTense || 'updated') + '.'); return; }
    toast(done.length ? done.length + ' ' + (action.pastTense || 'updated') + ', ' + failed.length + ' failed. See the details.' : 'No ' + entity + ' were ' + (action.pastTense || 'updated') + '.', 'danger');
    const body = h('div', { class: 'bulk-review' },
        h('p', { class: 'modal-sheet__message', text: done.length + ' ' + (action.pastTense || 'updated') + '. ' + failed.length + ' could not be processed and remain selected:' }),
        list(failed, (f) => h('li', {}, h('span', { class: 'strong', text: describeById ? describeById(f.id, f.label) : f.label }), h('span', { class: 'bulk-list__why', text: ' — ' + f.reason })), true, 'Show more'));
    const close = h('button', { type: 'button', class: 'btn btn-primary', text: 'Close' });
    const m = openModal({ title: action.label + ': some records failed', body, actions: [close], size: 'sm' });
    close.addEventListener('click', () => m.close(null));
}

/**
 * Activate / Deactivate pair for catalogue-style records (models, categories, suppliers, employees, accounts).
 * `isActive(row)`, `setActive(id, active)` (the existing service, which enforces permissions and business rules),
 * `blocked(row, active)` optional extra pre-check returning a reason. `refresh()` reloads the table afterwards.
 */
export function activationActions({ noun: plural, singular, id, label, isActive, setActive, refresh, blocked, deactivateText, activateText, canManage = true }) {
    if (!canManage) { return []; }
    const make = (active) => ({
        key: active ? 'activate' : 'deactivate',
        label: active ? 'Activate' : 'Deactivate',
        tone: active ? null : 'danger',
        pastTense: active ? 'activated' : 'deactivated',
        confirmLabel: active ? 'Activate' : 'Deactivate',
        title: (n) => (active ? 'Activate ' : 'Deactivate ') + n + ' ' + (n === 1 ? singular : plural) + '?',
        message: active ? activateText : deactivateText,
        eligibility: (row) => (isActive(row) === active ? 'Already ' + (active ? 'active' : 'inactive') + '.' : (blocked && blocked(row, active)) || null),
        run: async (rows) => { const out = await runEach(rows, (r) => setActive(id(r), active), { id, label }); await refresh(); return out; },
    });
    return [make(true), make(false)];
}
