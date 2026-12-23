/* My Clearance: read-only progress. Employees cannot approve or complete their own clearance. */
import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';
import { badge, details, fmtDate, emptyState } from '../../core/ui.js';
import { setHeaderActions } from '../../core/page.js';
import { myClearance } from '../../services/selfService.js';
import { fillPanel } from '../shared/components/ui-parts.js';
import { openReturnRequest } from './components/employee-dialogs.js';

export async function mount(root) {
    async function render() {
        const c = await myClearance();
        setHeaderActions();
        if (!c.clearance) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No active clearance', text: 'You have no IT clearance in progress. If you are leaving, an administrator starts this for you.' })));
            return;
        }
        const cl = c.clearance;
        const returnBtn = (e) => h('button', { type: 'button', class: 'btn btn-light btn-sm', onclick: async () => {
            try { const out = await openReturnRequest({ assignmentId: e.assignmentId }); if (out !== null) { toast('Return request submitted.'); render(); } } catch (err) { toast(err.message, 'danger'); }
        } }, 'Request return');
        // The summary strip, grid and panel frames are rendered by app/Views/pages/employee/my-clearance/index.php.
        root.querySelector('[data-slot="summary"]').replaceChildren(
            h('span', { class: 'mono asset-head__tag', text: cl.id }),
            badge(c.status),
            h('span', { class: 'asset-head__meta', text: 'Last day ' + fmtDate(cl.lastDay) + (c.daysLeft >= 0 ? ' · ' + c.daysLeft + ' days left' : '') }));
        root.querySelectorAll('[data-notice]').forEach((n) => n.remove());
        if (c.status === 'Ready for Approval') {
            const n = h('div', { class: 'callout', 'data-notice': '' }, icon('info', 16), h('div', { text: 'Everything is verified. Waiting for an administrator to approve your clearance.' }));
            root.querySelector('[data-slot="grid"]').before(n);
        }
        fillPanel(root, 'progress', h('div', { class: 'panel-body' },
                    h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': String(c.percent), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', { class: 'progress__bar', style: 'width:' + c.percent + '%' })),
                    h('p', { class: 'page-note', text: c.done + ' of ' + c.total + ' steps done' }),
                    h('ul', { class: 'checklist' }, c.items.map((i) => h('li', { class: 'checklist__item' + (i.done ? ' is-done' : '') }, h('span', { class: 'checklist__mark' }, i.done ? icon('check', 12) : null), h('span', { class: 'checklist__text', text: i.label }))))));
        fillPanel(root, 'equipment', c.equipment.length
                    ? h('ul', { class: 'queue' }, c.equipment.map((e) => h('li', { class: 'queue__item' }, h('span', { class: 'queue__text', text: e.name + ' · ' + e.tag }), e.returnId ? badge('Return requested', 'indigo') : returnBtn(e))))
                    : h('p', { class: 'panel-body page-note', text: 'You hold no equipment. Nothing to return.' }));
        fillPanel(root, 'details', details([['Reason', cl.reason], ['Started', fmtDate(cl.startedAt)], ['Open issues', String(c.openIssues)], ['Shared items you are responsible for', String(c.sharedContact)]]));
    }
    await render();
}
