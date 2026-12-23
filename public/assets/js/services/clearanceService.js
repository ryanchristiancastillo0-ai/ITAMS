/*
 * IT clearance: the offboarding checklist for someone leaving. Pending -> In Progress -> Cleared (or Cancelled).
 * The equipment item is derived: it is done only when the employee no longer holds any asset. Clearing deactivates the employee.
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { nextRef, holderName, event } from './txCommon.js';
import { requireCap } from './access.js';
import { pushNotice } from './notificationService.js';
import { resolveRecord, maskedHref } from '../core/idMask.js';

export const REASONS = ['Resignation', 'Termination', 'End of contract', 'Retirement', 'Internal transfer'];
export const STATUSES = ['Pending', 'In Progress', 'Cleared', 'Cancelled'];
const ITEMS = [['equipment', 'Return or account for all assigned equipment', true], ['supplies', 'Return unused consumables and supplies', false], ['accounts', 'Disable system accounts and e-mail', false],
    ['data', 'Back up and hand over work data', false], ['access', 'Collect ID badge and access cards', false], ['signoff', 'IT manager sign-off', false]];
const OPEN = ['Pending', 'In Progress'];
const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

const held = (s, empId) => s.assignments.filter((a) => a.status === 'active' && a.holderType === 'employee' && a.holderId === empId);
const asContact = (s, empId) => s.assignments.filter((a) => a.status === 'active' && a.holderType === 'department' && a.contactId === empId);

function items(s, c) {
    const outstanding = held(s, c.employeeId).length;
    return c.items.map((it) => (it.auto ? { ...it, status: outstanding === 0 ? 'Done' : 'Pending', derived: true } : it));
}

function join(s, c) {
    const e = s.employees.find((x) => x.id === c.employeeId), dept = s.departments.find((d) => d.id === e.departmentId);
    const its = items(s, c), open = OPEN.includes(c.status);
    return {
        id: c.id, employeeId: e.id, employee: e.name, position: e.position, department: dept ? dept.name : '—', reason: c.reason, lastDay: c.lastDay, status: c.status, open,
        outstanding: held(s, e.id).length, ready: c.status === 'In Progress' && held(s, e.id).length === 0 && !asContact(s, e.id).length && its.every((i) => i.status === 'Done'), done: its.filter((i) => i.status === 'Done').length, total: its.length, overdue: open && c.lastDay < s.today, daysToLast: days(s.today, c.lastDay),
    };
}

export async function listClearances() { const s = getState(); return s.clearances.map((c) => join(s, c)); }
export async function clearanceFacets() { const s = getState(); return { statuses: STATUSES, reasons: REASONS, departments: s.departments.map((d) => d.name) }; }
export async function clearanceSummary() {
    const s = getState();
    const rows = s.clearances.map((c) => join(s, c));
    return {
        progress: rows.filter((r) => r.status === 'In Progress').length, pending: rows.filter((r) => r.status === 'Pending').length, equipment: rows.filter((r) => r.open).reduce((n, r) => n + r.outstanding, 0),
        overdue: rows.filter((r) => r.overdue).length, cleared: rows.filter((r) => r.status === 'Cleared').length,
    };
}

export async function clearanceFormData() {
    const s = getState();
    const busy = new Set(s.clearances.filter((c) => OPEN.includes(c.status)).map((c) => c.employeeId));
    return {
        today: s.today,
        employees: s.employees.filter((e) => !busy.has(e.id)).map((e) => ({ id: e.id, name: e.name + (e.status === 'inactive' ? ' (inactive)' : ''), held: held(s, e.id).length })).sort((a, b) => a.name.localeCompare(b.name)),
    };
}

export async function getClearance(id) {
    const s = getState();
    const c = resolveRecord(s.clearances, id);
    if (!c) { return null; }
    const e = s.employees.find((x) => x.id === c.employeeId);
    const prod = new Map(s.products.map((p) => [p.id, p]));
    const equipment = held(s, e.id).map((a) => {
        const asset = s.assets.find((x) => x.id === a.assetId);
        return { assignmentId: a.id, tag: asset.id, equipment: prod.get(asset.productId).name, serial: asset.serial, kind: a.kind === 'loan' ? 'Loan' : 'Permanent', startDate: a.startDate, dataBearing: Boolean(prod.get(asset.productId).dataBearing),
            returnId: (s.returns.find((r) => r.assignmentId === a.id && r.status === 'Pending') || {}).id || '' };
    });
    const shared = asContact(s, e.id).length;
    const its = items(s, c);
    const missing = its.filter((i) => i.status !== 'Done');
    return {
        row: join(s, c), clearance: c, employee: e, items: its, equipment, shared, startedBy: holderName(s, 'employee', c.startedBy),
        canComplete: c.status === 'In Progress' && !missing.length && !shared, blockers: [...missing.map((i) => i.label), ...(shared ? ['Hand over contact duty for ' + shared + ' shared item' + (shared > 1 ? 's' : '')] : [])], today: s.today,
    };
}

export async function createClearance(v) {
    requireCap('clearance.initiate');
    return transact((d) => {
        const errs = {};
        const e = d.employees.find((x) => x.id === v.employeeId);
        if (!e) { errs.employeeId = 'Choose an employee.'; }
        else if (d.clearances.some((c) => c.employeeId === e.id && OPEN.includes(c.status))) { errs.employeeId = e.name + ' already has an open clearance.'; }
        if (!REASONS.includes(v.reason)) { errs.reason = 'Choose a reason.'; }
        if (!v.lastDay) { errs.lastDay = 'Enter the last working day.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const actor = getActor();
        const id = nextRef(d.clearances, 'CLR-');
        d.clearances.push({ id, employeeId: e.id, reason: v.reason, lastDay: v.lastDay, status: 'Pending', startedAt: d.today, startedBy: actor ? actor.id : null, completedAt: null,
            items: ITEMS.map(([key, label, auto]) => ({ key, label, auto, status: 'Pending', doneAt: null, doneBy: null, note: '' })), events: [event(d.today, 'Scheduled', actor ? actor.name : 'System', 'Last working day ' + v.lastDay)] });
        pushNotice(d, { toId: e.id, type: 'clearance', category: 'information', priority: 'normal', eventKey: 'clearance.scheduled:' + id, referenceType: 'clearance', referenceId: id, text: 'IT clearance ' + id + ' was scheduled for your last working day (' + v.lastDay + ').', path: maskedHref('/organization/clearance', id), employeePath: '/my-clearance' });
        pushNotice(d, { toRole: 'it_staff', type: 'clearance', category: 'pending', priority: 'normal', eventKey: 'clearance.verification:' + id, referenceType: 'clearance', referenceId: id, text: id + ' scheduled for ' + e.name + '. Verify the returned equipment.', path: maskedHref('/organization/clearance', id) });
        audit(d, { action: 'Clearance scheduled', module: 'IT Clearance', record: id + ' · ' + e.name, after: { reason: v.reason, lastDay: v.lastDay } });
        return id;
    });
}

function open(d, id, allowed = OPEN) {
    const c = d.clearances.find((x) => x.id === id);
    if (!c) { throw new Error('Clearance not found.'); }
    if (!allowed.includes(c.status)) { throw new Error(c.id + ' is ' + c.status.toLowerCase() + ' and cannot be changed this way.'); }
    return c;
}
const who = () => { const a = getActor(); return a ? a.name : 'System'; };
const label = (d, c) => c.id + ' · ' + holderName(d, 'employee', c.employeeId);

export async function beginClearance(id) {
    requireCap('clearance.verify');
    return transact((d) => {
        const c = open(d, id, ['Pending']);
        c.status = 'In Progress'; c.events.push(event(d.today, 'Started', who(), 'Offboarding checklist opened'));
        audit(d, { action: 'Clearance started', module: 'IT Clearance', record: label(d, c) });
    });
}

/** Tick or untick a manual checklist item. */
export async function setClearanceItem(id, key, done, note = '') {
    requireCap('clearance.verify');
    return transact((d) => {
        const c = open(d, id, ['In Progress']);
        const it = c.items.find((x) => x.key === key);
        if (!it) { throw new Error('Unknown checklist item.'); }
        if (it.auto) { throw new Error('This item completes automatically once the employee holds no equipment.'); }
        it.status = done ? 'Done' : 'Pending'; it.doneAt = done ? d.today : null; it.doneBy = done ? (getActor() || {}).id || null : null; it.note = String(note || '').trim();
        c.events.push(event(d.today, done ? 'Checked' : 'Unchecked', who(), it.label));
        if (done && items(d, c).every((i) => i.status === 'Done') && !asContact(d, c.employeeId).length) { pushNotice(d, { toRole: 'admin', type: 'clearance', category: 'pending', priority: 'normal', eventKey: 'clearance.approval:' + c.id, referenceType: 'clearance', referenceId: c.id, text: c.id + ' is ready for your approval', path: maskedHref('/organization/clearance', c.id) }); }
        audit(d, { action: done ? 'Clearance item done' : 'Clearance item reopened', module: 'IT Clearance', record: label(d, c), after: { item: it.label } });
    });
}

export async function completeClearance(id) {
    requireCap('clearance.approve');
    return transact((d) => {
        const c = open(d, id, ['In Progress']);
        const e = d.employees.find((x) => x.id === c.employeeId);
        const left = held(d, e.id).length;
        if (left) { throw new Error(e.name + ' still holds ' + left + ' item' + (left > 1 ? 's' : '') + '. Return or transfer ' + (left > 1 ? 'them' : 'it') + ' first.'); }
        const shared = asContact(d, e.id).length;
        if (shared) { throw new Error(e.name + ' is still the contact person for ' + shared + ' shared item' + (shared > 1 ? 's' : '') + '.'); }
        const open2 = c.items.filter((i) => !i.auto && i.status !== 'Done');
        if (open2.length) { throw new FormError({}, 'Still to do: ' + open2.map((i) => i.label).join('; ') + '.'); }
        c.status = 'Cleared'; c.completedAt = d.today;
        const deactivate = c.reason !== 'Internal transfer' && e.status === 'active';
        if (deactivate) { e.status = 'inactive'; }
        c.events.push(event(d.today, 'Cleared', who(), deactivate ? 'Employee set to inactive' : 'Clearance completed'));
        pushNotice(d, { toId: e.id, type: 'clearance', category: 'success', priority: 'normal', eventKey: 'clearance.completed:' + c.id, referenceType: 'clearance', referenceId: c.id, text: c.id + ' is complete. You are cleared.', path: maskedHref('/organization/clearance', c.id), employeePath: '/my-clearance' });
        audit(d, { action: 'Clearance completed', module: 'IT Clearance', record: label(d, c), after: { employeeStatus: e.status } });
    });
}

export async function cancelClearance(id, note) {
    requireCap('clearance.initiate');
    return transact((d) => {
        const c = open(d, id);
        if (!String(note || '').trim()) { throw new FormError({ note: 'Please give a reason.' }); }
        c.status = 'Cancelled'; c.events.push(event(d.today, 'Cancelled', who(), note.trim()));
        audit(d, { action: 'Clearance cancelled', module: 'IT Clearance', record: label(d, c), after: { reason: note.trim() } });
    });
}
