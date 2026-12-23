import { h } from './dom.js';
import { icon } from './icons.js';

/*
 * Reusable row-selection state for a table. One instance per table (no shared/global state).
 *
 * The component never trusts row position: selection is keyed by the record's permanent id (String(rowId(row))).
 * dataTable holds every row in the browser (the demo has no server-side paging), so "all matching" is computed from the
 * current filtered set. When a real paged API exists, selectAllMatching() must become { filterSnapshot, excludedIds }
 * resolved on the server; the rest of the API is unchanged.
 *
 * options:
 *   rowId(row)            permanent identifier
 *   selectable(row)       false for rows that must never be selected (default: all)
 *   getRows()             every row the table currently has
 *   getMatching()         rows matching the current search/filters, in display order
 *   getPage()             rows on the current page, in display order
 *   onChange(state)       called after every state change
 */
export class TableSelection {
    constructor({ rowId, selectable = () => true, getRows, getMatching, getPage, onChange = () => {} }) {
        this.rowId = (r) => String(rowId(r));
        this.selectable = selectable;
        this.getRows = getRows;
        this.getMatching = getMatching;
        this.getPage = getPage;
        this.onChange = onChange;
        this.selected = new Set();
        this.allMatching = false; // true while the user's selection is "every matching record" (individual exclusions allowed)
        this.anchor = null;       // last clicked id, for Shift+click ranges
        this.ui = null;
        this.alive = true;
    }

    /** Elements owned by the table: { masters: [checkbox...], bar, render(state) }. */
    initialize(ui) { this.ui = ui; this.updateMasterCheckbox(); this.updateToolbar(); return this; }

    // ---- queries ----
    pageEligible() { return this.getPage().filter(this.selectable); }
    matchingEligible() { return this.getMatching().filter(this.selectable); }
    isSelected(id) { return this.selected.has(String(id)); }
    getSelectedIds() { return [...this.selected]; }
    getSelectedCount() { return this.selected.size; }
    /** Selected rows in the table's current display order (only rows that still exist). */
    getSelectedRows() {
        const byId = new Map(this.getRows().map((r) => [this.rowId(r), r]));
        return [...this.selected].map((id) => byId.get(id)).filter(Boolean);
    }
    getSelectionState() {
        const page = this.pageEligible(), matching = this.matchingEligible();
        const onPage = page.filter((r) => this.selected.has(this.rowId(r))).length;
        return {
            count: this.selected.size, pageEligible: page.length, pageSelected: onPage, matchingEligible: matching.length,
            allMatching: this.allMatching && this.selected.size === matching.length && matching.length > 0,
            master: !page.length || onPage === 0 ? 'none' : onPage === page.length ? 'all' : 'some',
        };
    }

    // ---- mutations ----
    _changed() { if (!this.alive) { return; } this.updateMasterCheckbox(); this.updateToolbar(); this.onChange(this.getSelectionState()); }
    _row(id) { return this.getRows().find((r) => this.rowId(r) === String(id)); }
    selectRow(id) { const r = this._row(id); if (r && this.selectable(r)) { this.selected.add(String(id)); this.anchor = String(id); this._changed(); } }
    deselectRow(id) { this.selected.delete(String(id)); this.allMatching = false; this.anchor = String(id); this._changed(); }
    deselectMany(ids) { ids.forEach((id) => this.selected.delete(String(id))); this.allMatching = false; this._changed(); }
    toggleRow(id, on = !this.isSelected(id)) { on ? this.selectRow(id) : this.deselectRow(id); }
    selectCurrentPage() { this.pageEligible().forEach((r) => this.selected.add(this.rowId(r))); this._changed(); }
    deselectCurrentPage() { this.pageEligible().forEach((r) => this.selected.delete(this.rowId(r))); this.allMatching = false; this._changed(); }
    selectAllMatching() { this.matchingEligible().forEach((r) => this.selected.add(this.rowId(r))); this.allMatching = true; this._changed(); }
    clearSelection() { if (!this.selected.size && !this.allMatching) { return; } this.selected.clear(); this.allMatching = false; this.anchor = null; this._changed(); }
    /** Select/deselect every eligible row between two ids in the current display order (Shift+click). */
    selectRange(fromId, toId, on) {
        const order = this.getPage().map((r) => this.rowId(r));
        const a = order.indexOf(String(fromId)), b = order.indexOf(String(toId));
        if (a < 0 || b < 0) { return false; }
        this.getPage().slice(Math.min(a, b), Math.max(a, b) + 1).filter(this.selectable).forEach((r) => (on ? this.selected.add(this.rowId(r)) : this.selected.delete(this.rowId(r))));
        if (!on) { this.allMatching = false; }
        this.anchor = String(toId); this._changed(); return true;
    }
    /** Drop ids that no longer exist or are no longer selectable (after the data is reloaded). Returns how many were dropped. */
    reconcile() {
        const live = new Set(this.getRows().filter(this.selectable).map(this.rowId));
        let dropped = 0;
        [...this.selected].forEach((id) => { if (!live.has(id)) { this.selected.delete(id); dropped++; } });
        if (dropped) { this.allMatching = false; }
        this._changed();
        return dropped;
    }

    /** Split the selected rows into those an action can process and those it cannot (with a reason each). */
    validateBulkAction(action, rows = this.getSelectedRows()) {
        const eligible = [], ineligible = [];
        rows.forEach((row) => {
            const reason = action.eligibility ? action.eligibility(row) : null;
            reason ? ineligible.push({ row, reason }) : eligible.push(row);
        });
        return { eligible, ineligible };
    }

    // ---- DOM ----
    updateMasterCheckbox() {
        if (!this.ui) { return; }
        const s = this.getSelectionState();
        this.ui.masters.forEach((m) => {
            m.disabled = s.pageEligible === 0;
            m.checked = s.master === 'all';
            m.indeterminate = s.master === 'some';
        });
    }
    updateToolbar() {
        if (!this.ui) { return; }
        const s = this.getSelectionState();
        this.ui.bar.hidden = s.count === 0;
        this.ui.bar.classList.toggle('is-open', s.count > 0);
        if (s.count) { this.ui.render(s); }
    }
    destroy() { this.alive = false; this.selected.clear(); this.ui = null; }
}

/** Build the plain-text count used by the toolbar and screen-reader announcements. */
export const countLabel = (n, entity) => n + ' ' + (n === 1 ? entity.replace(/ies$/, 'y').replace(/s$/, '') : entity) + ' selected';

/** A native checkbox with a comfortable hit area, used for rows and master checkboxes. */
export function checkbox({ label, id = null, className = '' }) {
    const input = h('input', { type: 'checkbox', class: 'form-check-input dt-check ' + className, 'aria-label': label, 'data-id': id });
    return { input, el: h('label', { class: 'dt-check-hit' }, input) };
}

export { icon };
