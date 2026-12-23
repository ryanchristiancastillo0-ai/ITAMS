import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { tabs } from '../../../core/tabs.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge, details, emptyState, fmtDate } from '../../../core/ui.js';
import { setHeaderActions, isAdmin, can } from '../../../core/page.js';
import { getEmployee, setEmployeeActive } from '../../../services/employeeService.js';
import { openEmployeeForm, openClearanceForm } from '../components/organization-dialogs.js';
import { panel, table, cell, headingFor, link, detailGrid, fillDetail, equipmentCell } from '../components/ui-parts.js';
import { createAvatar } from '../../../core/avatar.js';
import { maskId, maskedHref, canonicalizeUrlId } from '../../../core/idMask.js';

export async function mount(root, { args, ctx }) {
    const admin = can(ctx, 'employees.manage');
    const canClear = can(ctx, 'clearance.initiate');
    async function render() {
        // Links carry a masked person reference (P-xxxxxx); the API resolves it back to the real record.
        const ref = args.id;
        const d = await getEmployee(ref);
        if (d) { canonicalizeUrlId(d.row.id); }
        headingFor({ parentHref: '/organization/employees', parentLabel: 'Employees', title: d ? d.row.name : 'Employee not found', doc: d ? d.row.name : 'Employee not found' });
        if (!d) {
            root.replaceChildren(h('section', { class: 'panel' }, emptyState({ title: 'No employee ' + args.id, text: 'The record may not exist.', action: h('a', { class: 'btn btn-primary', href: '/organization/employees', text: 'Back to Employees' }) })));
            setHeaderActions();
            return;
        }
        const r = d.row;
        const again = async (fn, msg) => { try { const out = await fn(); if (out !== null) { toast(typeof msg === 'function' ? msg(out) : msg); await render(); } } catch (e) { toast(e.message, 'danger'); } };

        const acts = [];
        if (admin) { acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => openEmployeeForm(r), r.name + ' updated.') }, 'Edit')); }
        if (r.active && !r.clearance) {
            if (r.held && canClear) { acts.push(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => again(() => openClearanceForm({ employeeId: r.id }), (id) => 'Clearance ' + id + ' scheduled.') }, 'Start IT clearance')); }
            else if (admin && !r.held) { acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: async () => {
                if (!(await confirmDialog({ title: 'Deactivate ' + r.name + '?', message: 'They can no longer be assigned equipment. Their history is kept.', confirmLabel: 'Deactivate', tone: 'danger' }))) { return; }
                again(() => setEmployeeActive(r.id, false).then(() => true), r.name + ' deactivated.');
            } }, 'Deactivate')); }
        }
        if (!r.active && admin) { acts.push(h('button', { type: 'button', class: 'btn btn-light', onclick: () => again(() => setEmployeeActive(r.id, true).then(() => true), r.name + ' reactivated.') }, 'Reactivate')); }
        setHeaderActions(...acts);

        const eq = (list, empty) => (list.length ? table(['Assignment', 'Equipment', 'Type', 'Since', 'Due / ended', 'Status'], list.map((a) => h('tr', {},
            cell('Assignment', link(maskedHref('/assignments', a.id), a.id)), cell('Equipment', equipmentCell(a.equipment, a.tag)),
            cell('Type', a.kind), cell('Since', fmtDate(a.startDate)), cell('Due / ended', a.endDate ? fmtDate(a.endDate) : a.expectedReturn ? fmtDate(a.expectedReturn) : '—'), cell('Status', badge(a.status)))))
            : emptyState({ title: empty, text: '' }));

        const overview = detailGrid(
            panel('Employee', details([['ID', h('span', { class: 'mono', text: maskId(r.id) })], ['Name', r.name], ['Position', r.position], ['Department', r.department], ['E-mail', r.email], ['Hired', fmtDate(r.hireDate)], ['Status', badge(r.status)]])), // avatar shown in the page header
            panel('Equipment and activity', details([
                ['Equipment held', String(r.held)], ['Contact person for shared items', String(r.contactFor)], ['Past assignments', String(d.history.length)], ['Incidents reported', String(d.incidents)],
                ['IT clearance', r.clearance ? link(maskedHref('/organization/clearance', r.clearance), r.clearance) : null],
            ])));

        const clr = d.clearances.length ? table(['Clearance', 'Reason', 'Last day', 'Status'], d.clearances.map((c) => h('tr', {}, cell('Clearance', link(maskedHref('/organization/clearance', c.id), c.id)), cell('Reason', c.reason), cell('Last day', fmtDate(c.lastDay)), cell('Status', badge(c.status)))))
            : emptyState({ title: 'No IT clearance', text: 'A clearance checklist is created when this person leaves.' });

        fillDetail(root, {
            head: [
                createAvatar({ src: r.avatarUrl, name: r.name, size: 'xl', eager: true }),
                h('span', { class: 'mono asset-head__tag', text: maskId(r.id) }),
                badge(r.status),
                h('span', { class: 'asset-head__meta', text: r.position + ' · ' + r.department }),
            ],
            notices: [
                !r.active && r.held ? h('div', { class: 'callout' }, icon('alert', 16), h('div', { text: r.name + ' is inactive but still holds ' + r.held + ' item' + (r.held > 1 ? 's' : '') + '. Recover the equipment through their IT clearance.' })) : null,
            ],
            tabs: {
                overview: h('div', { class: 'page-body' }, overview),
                equipment: h('div', { class: 'page-body' }, eq(d.equipment, 'No equipment held'), d.shared.length ? panel('Shared items (contact person)', eq(d.shared, '')) : null),
                history: eq(d.history, 'No past assignments'),
                clearance: clr,
            },
            labels: {
                equipment: 'Equipment (' + (d.equipment.length + d.shared.length) + ')',
                history: 'History (' + d.history.length + ')',
                clearance: 'Clearance (' + d.clearances.length + ')',
            },
        });
    }
    await render();
}
