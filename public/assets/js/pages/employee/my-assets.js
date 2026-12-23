/* My Assets: equipment personally assigned to the signed-in employee, with the actions they are allowed to take. */
import { h } from '../../core/dom.js';
import { toast } from '../../core/toast.js';
import { emptyState } from '../../core/ui.js';
import { setHeaderActions } from '../../core/page.js';
import { myAssets } from '../../services/selfService.js';
import { acknowledgeAssignment } from '../../services/assignmentService.js';
import { equipmentCard } from './components/equipment-card.js';
import { openReturnRequest, openIssueReport, openDispute, openAssetDetails } from './components/employee-dialogs.js';
import { fillPanel } from '../shared/components/ui-parts.js';

export async function mount(root) {
    async function render() {
        const { active, history } = await myAssets();
        const done = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };
        const handlers = {
            details: (a) => openAssetDetails(a),
            acknowledge: (a) => done(() => acknowledgeAssignment(a.id).then(() => true), 'Receipt of ' + a.name + ' acknowledged.'),
            dispute: (a) => done(() => openDispute(a), 'Sent to IT. They will follow up.'),
            requestReturn: (a) => done(() => openReturnRequest({ assignmentId: a.id }), 'Return request submitted.'),
            reportIssue: (a) => done(() => openIssueReport({ tag: a.tag }), 'Issue reported. IT will review it.'),
        };
        setHeaderActions();
        // The grid, empty state and history frame are rendered by app/Views/pages/employee/my-assets/index.php.
        const grid = root.querySelector('[data-slot="active"]');
        grid.replaceChildren(...active.map((a) => equipmentCard(a, handlers)));
        grid.hidden = !active.length;
        root.querySelector('[data-slot="empty"]').hidden = active.length > 0;
        fillPanel(root, 'history', history.length ? h('ul', { class: 'queue' }, history.map((a) => h('li', { class: 'queue__item' }, h('span', { class: 'queue__text', text: a.name + ' · ' + a.tag }), h('span', { class: 'panel__meta', text: 'Returned ' + (a.endDate || '—') })))) : null);
    }
    await render();
}
