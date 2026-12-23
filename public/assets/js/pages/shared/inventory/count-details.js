import { h } from '../../../core/dom.js';
import { fillTabs } from '../components/ui-parts.js';
import { rowActions } from '../../../core/page.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, plural } from '../../../core/ui.js';
import { getCount, recordAsset, removeObservation, saveSupplyCounts, submitCount, cancelCount, decideProposal } from '../../../services/countService.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

const TONE = { 'In Progress': 'indigo', 'In Review': 'warning', Completed: 'success', Cancelled: 'neutral' };
const PTONE = { Pending: 'warning', Approved: 'success', Rejected: 'neutral' };
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }) : '—');
const cell = (label, ...kids) => h('td', { 'data-label': label }, ...kids);
const table = (heads, rows, cls = '') => h('div', { class: 'dt' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table table-itams dt-table ' + cls },
    h('thead', {}, h('tr', {}, heads.map((t) => h('th', { scope: 'col', text: t })))), h('tbody', {}, rows))));

export async function mount(root, { args, ctx }) {
    const title = document.querySelector('.page-heading__title');
    const trail = document.querySelector('.page-heading__sub');
    if (trail) { trail.replaceChildren(h('a', { href: '/inventory/count', class: 'crumb-link', text: 'Physical Count' })); }
    const isAdmin = ctx.role === 'admin';
    let tag = 'assets';
    // Remember which tab is open so a refresh after an action returns to it.
    root.querySelector('[data-slot="tabs"]').addEventListener('click', (e) => { const b = e.target.closest('.tabs__tab'); if (b) { tag = b.dataset.tab; } });

    async function render() {
        const d = await getCount(args.id);
        if (!d) {
            if (title) { title.textContent = 'Count not found'; }
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No count ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/inventory/count', text: 'Back to Physical Count' }) })));
            return;
        }
        canonicalizeUrlId(d.count.id);
        const c = d.count, open = c.status === 'In Progress';
        if (title) { title.textContent = c.id + ' · ' + d.location; }
        document.title = c.id + ' · ITAMS';

        // ---- Record observed assets ----
        const feedback = h('p', { class: 'count-feedback', role: 'status', 'aria-live': 'polite' });
        const input = h('input', { class: 'form-control mono-input', placeholder: 'Asset tag, e.g. AST-000012', 'aria-label': 'Asset tag', maxlength: 20, autocomplete: 'off' });
        const damaged = h('input', { type: 'checkbox', class: 'form-check-input', id: 'cnt-damaged' });
        const recordBtn = h('button', { type: 'submit', class: 'btn btn-primary', text: 'Record' });
        const say = (msg, tone) => { feedback.textContent = msg; feedback.dataset.tone = tone; };
        const form = h('form', { class: 'count-form', novalidate: true, onsubmit: async (e) => {
            e.preventDefault();
            if (recordBtn.disabled) { return; }
            recordBtn.disabled = true;
            try {
                const r = await recordAsset(c.id, input.value, damaged.checked);
                await render();
                const f = root.querySelector('.count-form input[type=text], .count-form input:not([type=checkbox])');
                const msg = r.result === 'duplicate' ? r.tag + ' (' + r.name + ') was already recorded. It is counted once.' : r.tag + ' · ' + r.name + (r.result === 'unexpected' ? ' recorded. It was not expected here.' : ' recorded.');
                const fb = root.querySelector('.count-feedback'); if (fb) { fb.textContent = msg; fb.dataset.tone = r.result === 'expected' ? 'ok' : 'warn'; }
                if (f) { f.focus(); }
            } catch (err) { say(err.message, 'error'); recordBtn.disabled = false; input.focus(); }
        } }, h('div', { class: 'count-form__row' }, input, h('label', { class: 'count-form__check', for: 'cnt-damaged' }, damaged, 'Damaged'), recordBtn));

        // ---- Tabs ----
        const assetsBody = d.assets.length ? table(['Asset tag', 'Equipment', 'Expected', 'Observed', 'Notes', ''], d.assets.map((a) => h('tr', {},
            cell('Asset tag', h('a', { class: 'mono row-link', href: maskedHref('/inventory/assets', a.tag), text: a.tag })), cell('Equipment', a.name),
            cell('Expected', a.expected ? 'Yes' : badge('Unexpected', 'warning')),
            cell('Observed', a.observed ? badge('Seen', 'success') : (open ? 'Not yet' : badge('Not found', 'danger'))),
            cell('Notes', a.damaged ? badge('Damaged', 'orange') : ''),
            cell('', open && a.observed ? rowActions([{ label: 'Remove', danger: true, title: 'Remove Item', desc: 'Remove this item from the observed list of this count.', onClick: async () => { try { await removeObservation(c.id, a.tag); await render(); } catch (e) { toast(e.message, 'danger'); } } }], a.tag) : ''))))
            : emptyState({ title: 'No item list kept', text: 'This is a historical count. Its totals are on the overview, but the item-level snapshot was not retained.' });

        const inputs = new Map();
        const suppliesBody = d.supplies.length ? h('div', {}, table(['Supply', 'Expected', 'Counted', 'Difference'], d.supplies.map((l) => {
            let ctl = '—';
            if (open) {
                const i = h('input', { type: 'number', min: 0, step: 1, class: 'form-control', 'aria-label': 'Counted ' + l.name, value: l.counted === undefined ? '' : l.counted });
                inputs.set(l.productId, i); ctl = i;
            } else if (l.counted !== undefined) { ctl = String(l.counted); }
            const diff = l.counted === undefined ? '—' : l.counted - l.expected;
            return h('tr', {}, cell('Supply', h('span', { class: 'strong', text: l.name })), cell('Expected', l.expected + ' ' + plural(l.expected, l.unit)), cell('Counted', ctl), cell('Difference', diff === 0 ? 'Matches' : typeof diff === 'number' ? (diff > 0 ? '+' : '') + diff : diff));
        })), open ? h('div', { class: 'wizard__row' }, h('span', { class: 'page-note', text: 'Count every line, then save. Differences become proposals only after you submit.' }), h('button', { type: 'button', class: 'btn btn-light', text: 'Save counts', onclick: async (e) => {
            const vals = {}; inputs.forEach((i, pid) => { vals[pid] = i.value === '' ? null : Number(i.value); });
            e.currentTarget.disabled = true;
            try { await saveSupplyCounts(c.id, vals); toast('Supply counts saved.'); await render(); } catch (err) { toast(err.message, 'danger'); e.currentTarget.disabled = false; }
        } })) : null) : emptyState({ title: 'No supplies expected', text: 'No supply stock was recorded at this location when the count started.' });

        const decide = async (p, approve) => {
            const ok = await confirmDialog({ title: (approve ? 'Approve' : 'Reject') + ' this adjustment?', message: p.type + ' · ' + p.ref + '. ' + (approve ? 'Inventory records will be updated now.' : 'Inventory records stay unchanged.'), confirmLabel: approve ? 'Approve' : 'Reject', tone: approve ? 'primary' : 'danger' });
            if (!ok) { return; }
            try { const status = await decideProposal(c.id, p.id, approve); toast(approve ? 'Adjustment approved and applied.' : 'Adjustment rejected.'); tag = 'review'; await render(); if (status === 'Completed') { toast('Count ' + c.id + ' is complete.'); } } catch (e) { toast(e.message, 'danger'); }
        };
        const reviewBody = c.proposals.length ? h('div', {}, c.status === 'In Review' && !isAdmin ? h('p', { class: 'page-note', text: 'Waiting for an administrator to review these differences.' }) : null,
            c.status === 'In Review' && isAdmin && c.startedBy === ctx.user.id ? h('p', { class: 'page-note', text: 'You started this count, so a different administrator must review its adjustments.' }) : null,
            table(['Type', 'Reference', 'Details', 'Status', ''], c.proposals.map((p) => h('tr', {}, cell('Type', h('span', { class: 'strong', text: p.type })), cell('Reference', p.ref), cell('Details', p.detail),
                cell('Status', badge(p.status, PTONE[p.status])),
                cell('', c.status === 'In Review' && p.status === 'Pending' && isAdmin && c.startedBy !== ctx.user.id ? rowActions([{ label: 'Approve', title: 'Approve Adjustment', desc: 'Approve this proposed stock adjustment.', onClick: () => decide(p, true) }, { label: 'Reject', danger: true, title: 'Reject Adjustment', desc: 'Decline this proposed stock adjustment.', onClick: () => decide(p, false) }], p.ref) : '')))))
            : emptyState({ title: open ? 'Not submitted yet' : 'No discrepancies', text: open ? 'Differences appear here after you submit the count.' : 'Everything counted matched the system.' });

        const expectedAssets = c.snapshot.assets.length || (c.summary && c.summary.expectedAssets) || 0;
        const headNodes = [
            h('span', { class: 'mono asset-head__tag', text: c.id }),
            badge(c.status, TONE[c.status]),
            c.archivedAt ? badge('Archived', 'neutral') : null,
            h('span', { class: 'asset-head__meta', text: d.location + ' · started ' + when(c.startedAt) + ' by ' + d.startedBy }),
        ];
        const overviewNode = details([['Expected assets', String(expectedAssets)], ['Observed assets', String(c.observedAssets.length || (c.summary ? c.summary.observedAssets : 0))],
            ['Supply lines', String(c.snapshot.supplies.length || (c.summary ? c.summary.supplyLines : 0))], ['Duplicate scans (counted once)', String(d.duplicates)], ['Discrepancies', String(c.proposals.length)],
            ['Completed', c.completedAt ? when(c.completedAt) : '—'], ['Approved by', d.approvedBy]]);

        const actionNodes = open ? [
            h('button', { type: 'button', class: 'btn btn-light', text: 'Cancel count', onclick: async () => {
            if (!(await confirmDialog({ title: 'Cancel this count?', message: 'The recorded observations will be kept on the count but no adjustments will be proposed.', confirmLabel: 'Cancel count', tone: 'danger' }))) { return; }
            try { await cancelCount(c.id); toast('Count cancelled.'); await render(); } catch (e) { toast(e.message, 'danger'); }
        } }),
            h('button', { type: 'button', class: 'btn btn-primary', text: 'Submit for review', onclick: async (e) => {
            const btn = e.currentTarget;
            const unseen = d.assets.filter((a) => a.expected && !a.observed).length;
            if (unseen && !(await confirmDialog({ title: 'Submit with ' + unseen + ' asset' + (unseen > 1 ? 's' : '') + ' not found?', message: 'Each unseen asset becomes a “missing” proposal for an administrator to review. Nothing is changed until then.', confirmLabel: 'Submit' }))) { return; }
            btn.disabled = true;
            try { const r = await submitCount(c.id); tag = 'review'; toast(r.discrepancies ? 'Submitted for review: ' + r.discrepancies + ' difference' + (r.discrepancies > 1 ? 's' : '') + '.' : 'Submitted. No differences found, the count is complete.'); await render(); }
            catch (err) { toast(err.message, 'danger'); btn.disabled = false; tag = 'supplies'; await render(); }
        } }),
        ] : [];

        // The summary strip, panel frames, tabs and action row are rendered by app/Views/pages/shared/inventory/count/show.php.
        root.querySelector('[data-slot="summary"]').replaceChildren(...headNodes.filter(Boolean));
        root.querySelector('[data-slot="overview"]').replaceChildren(overviewNode);
        const record = root.querySelector('[data-slot="record"]');
        [...record.children].slice(1).forEach((n) => n.remove());
        record.hidden = !open;
        if (open) {
            record.querySelector('.panel__meta').textContent = c.observedAssets.length + ' of ' + c.snapshot.assets.length + ' expected seen';
            record.append(form, feedback);
        }
        fillTabs(root, {
            tabs: { assets: assetsBody, supplies: suppliesBody, review: reviewBody },
            labels: { assets: 'Assets (' + d.assets.length + ')', supplies: 'Supplies (' + d.supplies.length + ')', review: 'Discrepancies (' + c.proposals.length + ')' },
            active: tag,
        });
        const actionsRow = root.querySelector('[data-slot="actions"]');
        actionsRow.replaceChildren(...actionNodes);
        actionsRow.hidden = !open;
    }
    await render();
}
