import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, timeline, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, rowActions, can } from '../../../core/page.js';
import { getClearance, beginClearance, setClearanceItem, completeClearance, cancelClearance } from '../../../services/clearanceService.js';
import { reasonDialog } from '../components/transaction-dialogs.js';
import { openReturnForm } from '../components/transaction-dialogs.js';
import { panel, table, cell, headingFor, toTimeline, link, detailGrid, fillDetail, equipmentCell } from '../components/ui-parts.js';
import { employeeHref, maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

export async function mount(root, { args, ctx }) {
    const canApprove = can(ctx, 'clearance.approve'), canCancel = can(ctx, 'clearance.initiate');
    async function render() {
        const d = await getClearance(args.id);
        headingFor({ parentHref: '/organization/clearance', parentLabel: 'IT Clearance', title: d ? d.row.id : 'Clearance not found', doc: d ? d.row.id : 'Clearance not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No clearance ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/organization/clearance', text: 'Back to IT Clearance' }) })));
            setHeaderActions();
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row, c = d.clearance, live = r.status === 'In Progress';
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(typeof msg === 'function' ? msg(out) : msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };

        const acts = [];
        if (r.open) {
            if (canCancel) acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => reasonDialog({ title: 'Cancel ' + r.id + '?', intro: r.employee + ' stays on the active staff list.', confirmLabel: 'Cancel clearance', run: (n) => cancelClearance(r.id, n) }), r.id + ' cancelled.') }, 'Cancel'));
            if (r.status === 'Pending') { acts.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => beginClearance(r.id).then(() => true), r.id + ' started.') }, 'Begin clearance')); }
            else if (canApprove) {
                acts.push(h('button', { type: 'button', class: 'btn btn-primary', disabled: !d.canComplete, title: d.canComplete ? null : 'Still to do: ' + d.blockers.join('; '), onclick: async () => {
                    if (!(await confirmDialog({ title: 'Complete ' + r.id + '?', message: c.reason === 'Internal transfer' ? r.employee + ' stays active.' : r.employee + ' will be set to inactive. This cannot be undone here.', confirmLabel: 'Complete clearance' }))) { return; }
                    again(() => completeClearance(r.id).then(() => true), r.employee + ' is cleared.');
                } }, icon('check', 16), 'Complete clearance'));
            }
        }
        setHeaderActions(...acts);

        const list = h('ul', { class: 'draft-list' }, d.items.map((it) => h('li', { class: 'draft-list__item' },
            h('div', {}, h('div', { class: 'strong', text: it.label }), h('div', { class: 'cell-stack__sub', text: it.derived ? (it.status === 'Done' ? 'Done · no equipment held' : 'Waiting · ' + r.outstanding + ' item' + (r.outstanding === 1 ? '' : 's') + ' still held') : it.status === 'Done' ? 'Done ' + fmtDate(it.doneAt) : 'Not done yet' })),
            h('div', { class: 'row-actions' }, badge(it.status === 'Done' ? 'Done' : 'Pending', it.status === 'Done' ? 'success' : 'warning'),
                !it.derived && live ? h('button', { type: 'button', class: 'row-action', text: it.status === 'Done' ? 'Undo' : 'Mark done', onclick: () => again(() => setClearanceItem(r.id, it.key, it.status !== 'Done').then(() => true), it.status === 'Done' ? 'Item reopened.' : 'Item marked done.') }) : null))));

        const equipment = d.equipment.length
            ? table(['Assignment', 'Equipment', 'Type', 'Since', 'Return', ''], d.equipment.map((e) => h('tr', {},
                cell('Assignment', link(maskedHref('/assignments', e.assignmentId), e.assignmentId)), cell('Equipment', equipmentCell(e.equipment, e.tag)),
                cell('Type', e.kind + (e.dataBearing ? ' · data-bearing' : '')), cell('Since', fmtDate(e.startDate)),
                cell('Return', e.returnId ? link(maskedHref('/returns', e.returnId), e.returnId) : badge('Not requested', 'warning')),
                cell('', !e.returnId && r.open ? rowActions([{ label: 'Request return', title: 'Request Return', desc: 'Ask for this equipment to be returned to inventory.', onClick: () => again(() => openReturnForm({ assignmentId: e.assignmentId }), (id) => 'Return ' + id + ' requested.') }], e.tag) : ''))))
            : emptyState({ title: 'No equipment held', text: d.shared ? 'Contact duty for ' + d.shared + ' shared item(s) must still be handed over.' : r.employee + ' has returned everything.' });

        const overview = detailGrid(
            panel('Employee', details([['Name', h('a', { class: 'row-link', href: employeeHref(r.employeeId), text: r.employee })], ['Position', r.position], ['Department', r.department], ['Account status', badge(d.employee.status === 'active' ? 'Active' : 'Inactive')]])),
            panel('Clearance', details([['Reference', h('span', { class: 'mono', text: r.id })], ['Status', badge(r.status, r.status === 'Cleared' ? 'success' : r.status === 'Pending' ? 'warning' : undefined)], ['Reason', c.reason], ['Last working day', fmtDate(c.lastDay)],
                ['Opened by', d.startedBy], ['Completed on', c.completedAt ? fmtDate(c.completedAt) : null], ['Checklist', r.done + ' of ' + r.total + ' done']])));

        fillDetail(root, {
            head: [
                h('span', { class: 'mono asset-head__tag', text: r.id }),
                badge(r.status, r.status === 'Cleared' ? 'success' : r.status === 'Pending' ? 'warning' : undefined),
                h('span', { class: 'asset-head__meta', text: r.employee + ' · ' + r.reason + ' · last day ' + fmtDate(c.lastDay) }),
            ],
            notices: [
                r.overdue ? h('div', { class: 'callout' }, icon('alert', 16), h('div', { text: 'The last working day has passed and the clearance is not complete.' })) : null,
                r.status === 'Pending' ? h('div', { class: 'callout' }, icon('info', 16), h('div', { text: 'Begin the clearance to start ticking off the checklist.' })) : null,
                r.open && d.canComplete && live && !canApprove ? h('div', { class: 'callout' }, icon('info', 16), h('div', { text: 'Everything is verified. Waiting for an administrator to approve this clearance.' })) : null,
                r.open && !d.canComplete && live ? h('div', { class: 'callout' }, icon('info', 16), h('div', {}, h('strong', { text: 'Before this can be completed:' }), h('ul', {}, d.blockers.map((b) => h('li', { text: b }))))) : null,
            ],
            tabs: {
                checklist: list,
                equipment: equipment,
                overview: h('div', { class: 'page-body' }, overview),
                activity: timeline(toTimeline(c.events)),
            },
            labels: {
                checklist: 'Checklist (' + r.done + '/' + r.total + ')',
                equipment: 'Equipment (' + d.equipment.length + ')',
            },
        });
    }
    await render();
}
