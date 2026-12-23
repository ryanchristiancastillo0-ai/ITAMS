import { h } from '../../core/dom.js';
import { toast } from '../../core/toast.js';
import { confirmDialog } from '../../core/modal.js';
import { badge, details, emptyState, timeline, fmtDate } from '../../core/ui.js';
import { setHeaderActions } from '../../core/page.js';
import { getRequest, cancelRequest } from '../../services/requestService.js';
import { headingFor, toTimeline, fillPanel } from '../shared/components/ui-parts.js';
import { canonicalizeUrlId } from '../../core/idMask.js';

export async function mount(root, { args }) {
    async function render() {
        const d = await getRequest(args.id);
        headingFor({ parentHref: '/employee/my-requests', parentLabel: 'My Requests', title: d ? d.row.id : 'Request not found', doc: d ? d.row.id : 'Request not found' });
        if (!d) {
            setHeaderActions();
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'Request not found', text: 'It may not exist or is not yours.', action: h('a', { class: 'btn btn-primary', href: '/employee/my-requests', text: 'My Requests' }) })));
            return;
        }
        canonicalizeUrlId(d.row.id);
        const r = d.row;
        const cancel = h('button', { type: 'button', class: 'btn btn-light', onclick: async () => {
            if (!(await confirmDialog({ title: 'Cancel ' + r.id + '?', message: 'The request will be withdrawn.', confirmLabel: 'Cancel request', tone: 'danger' }))) { return; }
            try { await cancelRequest(r.id); toast(r.id + ' cancelled.'); render(); } catch (e) { toast(e.message, 'danger'); }
        } }, 'Cancel request');
        setHeaderActions(...(r.status === 'Pending' ? [cancel] : []));
        // The panel frames are rendered by app/Views/pages/employee/my-requests/show.php.
        fillPanel(root, 'request', details([['Reference', h('span', { class: 'mono', text: r.id })], ['Status', badge(r.status)], ['Submitted', fmtDate(r.createdAt)], ['Needed by', fmtDate(r.neededBy)], ['Decision note', r.decisionNote || null]]));
        fillPanel(root, 'item', details([['Item', r.product], ['Quantity', r.qty + ' ' + r.unit], ['Reason', r.justification], ['Notes', r.notes || null]]));
        fillPanel(root, 'progress', timeline(toTimeline(d.events)));
    }
    await render();
}
