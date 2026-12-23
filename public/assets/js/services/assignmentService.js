/*
 * Assignments: who holds which individually tracked asset. One active assignment per asset (never two holders).
 * Creating, acknowledging and extending are atomic with their audit entry.
 */
import { getState, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { DEPT_FLOOR } from '../mock/seed.js';
import { nextRef, byId, holderName, holderDepartment, openLock, assetLabel, event } from './txCommon.js';
import { requireCap } from './access.js';
import { pushNotice } from './notificationService.js';
import { resolveRecord, maskedHref } from '../core/idMask.js';
import { requireSelf, actorRole } from './access.js';

export const KINDS = ['Permanent', 'Loan'];
export const STATES = ['Active', 'Overdue', 'Returned', 'Transferred', 'Lost'];

/** Display state of an assignment (derived, never stored). */
export function assignmentState(a, assetStatus, today) {
    if (a.status === 'active') { return a.kind === 'loan' && a.expectedReturn && a.expectedReturn < today ? 'Overdue' : 'Active'; }
    if (a.endReason === 'Transferred') { return 'Transferred'; }
    return assetStatus === 'Lost' ? 'Lost' : 'Returned';
}
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

function join(s, a) {
    const asset = s.assets.find((x) => x.id === a.assetId), p = s.products.find((x) => x.id === asset.productId);
    const dept = holderDepartment(s, a.holderType, a.holderId);
    const holderRec = a.holderType === 'employee' ? s.employees.find((e) => e.id === a.holderId) : null;
    const state = assignmentState(a, asset.status, s.today);
    return {
        id: a.id, tag: asset.id, equipment: p.name, category: s.categories.find((c) => c.id === p.categoryId).name, serial: asset.serial,
        holderType: a.holderType, holderId: a.holderId, holder: holderName(s, a.holderType, a.holderId), holderSub: a.holderType === 'department' ? 'Shared department' : holderRec ? holderRec.position + (holderRec.status === 'inactive' ? ' · inactive' : '') : '',
        holderInactive: Boolean(holderRec && holderRec.status === 'inactive'), department: dept ? dept.name : '—',
        contact: a.contactId ? holderName(s, 'employee', a.contactId) : '', kind: a.kind === 'loan' ? 'Loan' : 'Permanent', startDate: a.startDate, expectedReturn: a.expectedReturn || '', endDate: a.endDate || '',
        acknowledged: Boolean(a.acknowledged), state, overdueDays: state === 'Overdue' ? daysBetween(a.expectedReturn, s.today) : 0, open: a.status === 'active', locked: a.status === 'active' ? openLock(s, a.assetId) : '',
    };
}

export async function listAssignments() {
    const s = getState();
    return s.assignments.map((a) => join(s, a));
}

export async function assignmentFacets() {
    const s = getState();
    return { departments: s.departments.map((d) => d.name), states: STATES, kinds: KINDS };
}

export async function assignmentSummary() {
    const s = getState();
    const rows = s.assignments.map((a) => join(s, a));
    const open = rows.filter((r) => r.open);
    return {
        active: open.length, loans: open.filter((r) => r.kind === 'Loan').length, overdue: open.filter((r) => r.state === 'Overdue').length,
        unacknowledged: open.filter((r) => !r.acknowledged).length, inactiveHolders: open.filter((r) => r.holderInactive).length,
        returned30: s.assignments.filter((a) => a.status === 'closed' && a.endDate && daysBetween(a.endDate, s.today) <= 30 && daysBetween(a.endDate, s.today) >= 0).length,
    };
}

/** Everything the "New assignment" form offers. */
export async function assignmentFormData() {
    const s = getState();
    const prod = byId(s.products);
    return {
        today: s.today, defaultLoanDays: ((s.settings || {}).org || {}).defaultLoanDays || 30,
        assets: s.assets.filter((a) => a.status === 'Available' && !a.archivedAt && !openLock(s, a.id)).map((a) => ({ id: a.id, productId: a.productId, label: a.id + ' · ' + prod.get(a.productId).name + ' · ' + (a.serial || 'no serial'), condition: a.condition }))
            .sort((x, y) => x.id.localeCompare(y.id)),
        employees: s.employees.filter((e) => e.status === 'active').map((e) => ({ id: e.id, name: e.name, departmentId: e.departmentId })),
        departments: s.departments.filter((d) => d.active).map((d) => ({ id: d.id, name: d.name })),
    };
}

/** Full record for the detail page. Null if unknown. */
export async function getAssignment(id) {
    const s = getState();
    const a = resolveRecord(s.assignments, id);
    if (!a) { return null; }
    const row = join(s, a);
    const asset = s.assets.find((x) => x.id === a.assetId), p = s.products.find((x) => x.id === asset.productId);
    const returns = s.returns.filter((r) => r.assignmentId === a.id);
    const transfers = s.transfers.filter((t) => t.assignmentId === a.id);
    const events = [event(a.startDate, 'Assigned', '', (a.kind === 'loan' ? 'Temporary loan' : 'Permanent assignment') + ' to ' + row.holder)];
    returns.forEach((r) => (r.events || []).forEach((e) => events.push({ ...e, status: 'Return · ' + e.status, ref: r.id })));
    transfers.forEach((t) => (t.events || []).forEach((e) => events.push({ ...e, status: 'Transfer · ' + e.status, ref: t.id })));
    if (a.endDate && !returns.length) { events.push(event(a.endDate, row.state, '', a.endReason ? 'Assignment closed (' + a.endReason.toLowerCase() + ')' : 'Assignment closed')); }
    events.sort((m, n) => n.date.localeCompare(m.date));
    const siblings = s.assignments.filter((x) => x.assetId === a.assetId && x.id !== a.id).map((x) => join(s, x)).sort((m, n) => n.startDate.localeCompare(m.startDate));
    return {
        row, assignment: a, asset, product: p, dataBearing: Boolean(p.dataBearing), location: asset.locationId ? s.locations.find((l) => l.id === asset.locationId).name : 'Unknown',
        returns, transfers, events, siblings, assetLabel: assetLabel(s, asset.id), today: s.today,
    };
}

function validate(d, v) {
    const asset = d.assets.find((x) => x.id === v.assetId);
    if (!asset) { throw new FormError({ assetId: 'Choose an asset.' }); }
    if (asset.status !== 'Available') { throw new FormError({ assetId: asset.id + ' is ' + asset.status.toLowerCase() + ' and cannot be assigned.' }); }
    const lock = openLock(d, asset.id);
    if (lock) { throw new FormError({ assetId: lock }); }
    if (d.assignments.some((x) => x.assetId === asset.id && x.status === 'active')) { throw new FormError({ assetId: 'This asset already has an active holder.' }); }
    const errs = {};
    if (v.holderType === 'department') {
        if (!d.departments.some((x) => x.id === v.departmentId && x.active)) { errs.departmentId = 'Choose a department.'; }
        if (!d.employees.some((x) => x.id === v.contactId && x.status === 'active')) { errs.contactId = 'A shared department assignment needs a contact person.'; }
    } else if (!d.employees.some((x) => x.id === v.employeeId && x.status === 'active')) { errs.employeeId = 'Choose an active employee.'; }
    if (!v.startDate) { errs.startDate = 'Start date is required.'; } else if (v.startDate > d.today) { errs.startDate = 'Start date cannot be in the future.'; }
    if (v.kind === 'loan') {
        if (!v.expectedReturn) { errs.expectedReturn = 'A loan needs an expected return date.'; }
        else if (v.startDate && v.expectedReturn <= v.startDate) { errs.expectedReturn = 'Return date must be after the start date.'; }
    }
    if (Object.keys(errs).length) { throw new FormError(errs); }
    return asset;
}

export async function createAssignment(v) {
    requireCap('assignments.create');
    return transact((d) => {
        const asset = validate(d, v);
        const holderType = v.holderType === 'department' ? 'department' : 'employee';
        const holderId = holderType === 'department' ? v.departmentId : v.employeeId;
        const id = nextRef(d.assignments, 'ASN-');
        const rec = { id, assetId: asset.id, holderType, holderId, contactId: holderType === 'department' ? v.contactId : null, kind: v.kind, startDate: v.startDate, expectedReturn: v.kind === 'loan' ? v.expectedReturn : null, acknowledged: false, status: 'active', notes: v.notes || '' };
        d.assignments.push(rec);
        asset.status = 'Assigned';
        const dept = holderDepartment(d, holderType, holderId);
        asset.locationId = (dept && (dept.floorId || DEPT_FLOOR[dept.name])) || asset.locationId;
        audit(d, { action: 'Asset assigned', module: 'Assignments', record: id + ' · ' + assetLabel(d, asset.id), after: { holder: holderName(d, holderType, holderId), kind: v.kind, expectedReturn: rec.expectedReturn } });
        if (holderType === 'employee') { pushNotice(d, { toId: holderId, type: 'assignment', category: 'success', priority: 'normal', eventKey: 'assignment.created:' + id, referenceType: 'assignment', referenceId: id, text: assetLabel(d, asset.id) + ' was assigned to you. Please acknowledge receipt.', path: maskedHref('/assignments', id), employeePath: '/my-assets' }); }
        return id;
    });
}

function active(d, id) {
    const a = d.assignments.find((x) => x.id === id);
    if (!a) { throw new Error('Assignment not found.'); }
    if (a.status !== 'active') { throw new Error(a.id + ' is no longer active.'); }
    return a;
}

/** Staff records that the holder confirmed receipt of the equipment. */
export async function acknowledgeAssignment(id) {
    return transact((d) => {
        const a = active(d, id);
        if (actorRole() === 'employee') { requireCap('assignments.acknowledge.own'); requireSelf(a.holderId, 'You can only acknowledge equipment assigned to you.'); if (a.holderType !== 'employee') { throw new Error('Shared department equipment is acknowledged by IT staff.'); } }
        else { requireCap('assignments.create'); }
        if (a.acknowledged) { throw new Error('Receipt was already acknowledged.'); }
        a.acknowledged = true; a.acknowledgedAt = d.today;
        audit(d, { action: 'Assignment acknowledged', module: 'Assignments', record: a.id + ' · ' + assetLabel(d, a.assetId), after: { acknowledged: true } });
    });
}

/** Records that a reminder was sent to a holder who has not acknowledged (the demo has no real e-mail). */
export async function sendReminder(id) {
    requireCap('assignments.create');
    return transact((d) => {
        const a = active(d, id);
        a.reminders = (a.reminders || 0) + 1; a.lastReminder = d.today;
        audit(d, { action: 'Reminder sent', module: 'Assignments', record: a.id + ' · ' + assetLabel(d, a.assetId), after: { reminders: a.reminders } });
        return a.reminders;
    });
}

export async function extendLoan(id, newDate) {
    requireCap('assignments.create');
    return transact((d) => {
        const a = active(d, id);
        if (a.kind !== 'loan') { throw new Error('Only loans have a return date.'); }
        if (!newDate) { throw new FormError({ expectedReturn: 'Choose the new return date.' }); }
        if (newDate <= d.today) { throw new FormError({ expectedReturn: 'The new return date must be after today (' + d.today + ').' }); }
        if (a.expectedReturn && newDate <= a.expectedReturn) { throw new FormError({ expectedReturn: 'It must be later than the current return date.' }); }
        const before = a.expectedReturn;
        a.expectedReturn = newDate;
        audit(d, { action: 'Loan extended', module: 'Assignments', record: a.id + ' · ' + assetLabel(d, a.assetId), before: { expectedReturn: before }, after: { expectedReturn: newDate } });
    });
}

/** The holder reports that the handover is wrong (not received, wrong item, or missing accessories). IT staff are notified. */
export async function disputeAssignment(id, note) {
    requireCap('assignments.acknowledge.own');
    return transact((d) => {
        const a = active(d, id);
        requireSelf(a.holderId, 'You can only dispute equipment assigned to you.');
        if (a.holderType !== 'employee') { throw new Error('Only a personal assignment can be disputed here.'); }
        if (a.acknowledged) { throw new Error('You already acknowledged this equipment.'); }
        if (!String(note || '').trim()) { throw new FormError({ note: 'Tell IT what is wrong with the handover.' }); }
        a.dispute = { note: note.trim(), at: d.today };
        audit(d, { action: 'Handover disputed', module: 'Assignments', record: a.id + ' · ' + assetLabel(d, a.assetId), after: { note: note.trim() } });
        pushNotice(d, { toRole: 'it_staff', type: 'assignment', category: 'warning', priority: 'high', eventKey: 'assignment.disputed:' + a.id, referenceType: 'assignment', referenceId: a.id, text: holderName(d, 'employee', a.holderId) + ' disputed the handover of ' + assetLabel(d, a.assetId), path: maskedHref('/assignments', a.id) });
    });
}
