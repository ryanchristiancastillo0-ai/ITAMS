import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate } from '../../../core/ui.js';
import { setHeaderActions } from '../../../core/page.js';
import { getAssignment, acknowledgeAssignment, sendReminder } from '../../../services/assignmentService.js';
import { openReturnForm, openTransferForm, openExtendLoan } from '../components/transaction-dialogs.js';
import { panel, table, cell, headingFor, toTimeline, link, detailGrid, fillDetail, equipmentDetail } from '../components/ui-parts.js';
import { personInlineForEmployee } from '../../../core/avatar.js';
import { maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

const shown = (state) => state;

export async function mount(root, { args }) {
    async function render() {
        const d = await getAssignment(args.id);
        headingFor({ parentHref: '/assignments', parentLabel: 'Assignments', title: d ? d.row.id : 'Assignment not found', doc: d ? d.row.id : 'Assignment not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No assignment ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/assignments', text: 'Back to Assignments' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, a = d.assignment, p = d.product;
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(typeof msg === 'function' ? msg(out) : msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };

        // ---- page actions ----
        const actions = [h('button', { type: 'button', class: 'btn btn-light', onclick: () => window.print() }, icon('printer', 16), 'Print form')];
        if (r.open) {
            if (!r.locked) { actions.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => openTransferForm({ type: 'Holder', assetId: r.tag }), (id) => 'Transfer ' + id + ' requested.') }, icon('transfers', 16), 'Transfer')); }
            if (r.kind === 'Loan') { actions.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => openExtendLoan(r), 'Loan extended.') }, 'Extend loan')); }
            if (!r.acknowledged) { actions.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => acknowledgeAssignment(r.id).then(() => true), 'Receipt acknowledged.') }, 'Mark acknowledged')); }
            actions.push(h('button', { type: 'button', class: 'btn btn-primary', disabled: Boolean(r.locked), title: r.locked || null, onclick: () => again(() => openReturnForm({ assignmentId: r.id }), (id) => 'Return ' + id + ' requested.') }, icon('returns', 16), 'Request return'));
        }
        setHeaderActions(...actions);

        // ---- overview ----
        const holderRec = r.holderType === 'employee'
            ? [['Holder', personInlineForEmployee(r.holder, r.holderId)], ['Position', r.holderSub]]
            : [['Holder', r.holder + ' (shared department)'], ['Contact person', a.contactId ? personInlineForEmployee(r.contact, a.contactId) : r.contact]];
        const overview = detailGrid(
            panel('Assignment', details([
                ['Reference', h('span', { class: 'mono', text: r.id })], ['Type', r.kind === 'Loan' ? 'Temporary loan' : 'Permanent'], ['Start date', fmtDate(r.startDate)],
                ['Expected return', r.expectedReturn ? fmtDate(r.expectedReturn) + (r.state === 'Overdue' ? ' · ' + r.overdueDays + ' days overdue' : '') : null], ['Ended', r.endDate ? fmtDate(r.endDate) + (a.endReason ? ' · ' + a.endReason : '') : null],
                ['Receipt acknowledged', r.open ? (r.acknowledged ? 'Yes' + (a.acknowledgedAt ? ' · ' + fmtDate(a.acknowledgedAt) : '') : 'Pending' + (a.reminders ? ' · ' + a.reminders + ' reminder' + (a.reminders > 1 ? 's' : '') + ' sent' : '')) : null],
                ['Notes', a.notes],
            ])),
            panel('Holder', details([...holderRec, ['Department', r.department], ['Employment', r.holderInactive ? badge('Inactive', 'neutral') : null]])),
            panel('Equipment', equipmentDetail(p, [
                ['Asset tag', link(maskedHref('/inventory/assets', r.tag), r.tag)], ['Product model', p.name], ['Brand', p.brand], ['Serial number', h('span', { class: 'mono', text: r.serial || '—' })],
                ['Condition', d.asset.condition], ['Asset status', badge(d.asset.status)], ['Current location', d.location],
            ])),
            panel('Related transactions', d.returns.length || d.transfers.length
                ? h('ul', { class: 'draft-list' }, [...d.returns.map((x) => [maskedHref('/returns', x.id), x.id, 'Return · ' + x.reason, x.status]), ...d.transfers.map((x) => [maskedHref('/transfers', x.id), x.id, 'Transfer · ' + x.reason, x.status])].map(([href, id, text, st]) => h('li', { class: 'draft-list__item' },
                    h('div', {}, link(href, id), h('div', { class: 'cell-stack__sub', text })), badge(st))))
                : h('p', { class: 'text-muted mb-0', text: 'No returns or transfers have been requested for this assignment.' })));

        const callouts = [];
        if (r.state === 'Overdue') { callouts.push(h('div', { class: 'callout' }, icon('alert', 16), h('div', {}, h('strong', { text: 'This loan is ' + r.overdueDays + ' day' + (r.overdueDays === 1 ? '' : 's') + ' overdue.' }), h('div', { text: 'Extend the loan, or request the return from ' + r.holder + '.' })))); }
        if (r.holderInactive && r.open) { callouts.push(h('div', { class: 'callout' }, icon('alert', 16), h('div', {}, h('strong', { text: r.holder + ' is no longer active.' }), h('div', { text: 'Recover this equipment or transfer it to a current employee.' })))); }
        if (r.open && !r.acknowledged) {
            callouts.push(h('div', { class: 'callout' }, icon('info', 16), h('div', {}, h('strong', { text: 'Waiting for the holder to acknowledge receipt.' }),
                h('div', {}, h('button', { type: 'button', class: 'row-action', text: 'Send a reminder', onclick: () => again(() => sendReminder(r.id), (n) => 'Reminder sent to ' + r.holder + ' (' + n + ' so far).') })))));
        }
        if (r.locked) { callouts.push(h('div', { class: 'callout' }, icon('info', 16), h('div', { text: r.locked + ' Complete or cancel it first.' }))); }

        const history = d.siblings.length
            ? table(['Reference', 'Holder', 'Type', 'Start', 'End', 'Status'], d.siblings.map((x) => h('tr', {}, cell('Reference', link(maskedHref('/assignments', x.id), x.id)), cell('Holder', x.holder + (x.holderType === 'department' ? ' (shared)' : '')), cell('Type', x.kind),
                cell('Start', fmtDate(x.startDate)), cell('End', x.endDate ? fmtDate(x.endDate) : '—'), cell('Status', badge(shown(x.state))))))
            : emptyState({ title: 'First assignment', text: 'This unit has not been assigned to anyone else.' });

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(shown(r.state)),
                h('span', { class: 'asset-head__meta', text: r.equipment + ' · ' + r.tag + ' · ' + r.holder }),
            ],
            notices: [
                ...callouts,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                activity: timeline(toTimeline(d.events)),
                history: history,
            },
            labels: {
                history: 'Asset history (' + d.siblings.length + ')',
            },
        });
    }
    await render();
}
