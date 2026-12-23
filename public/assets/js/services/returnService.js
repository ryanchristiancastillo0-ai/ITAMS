/*
 * Returns: equipment coming back from its holder. A request stays Pending until staff receive and inspect the item;
 * completing it closes the assignment and sets the asset's new status and location in one atomic commit.
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { nextRef, holderName, openLock, assetLabel, event } from './txCommon.js';
import { requireCap } from './access.js';
import { pushNotice } from './notificationService.js';
import { resolveRecord, maskedHref } from '../core/idMask.js';

export const REASONS = ['End of loan period', 'Equipment upgrade', 'No longer needed', 'Employee left the company', 'Replaced after repair', 'Project ended', 'Defective or faulty', 'Other'];
export const CONDITIONS = ['New', 'Good', 'Fair', 'Poor'];
export const OUTCOMES = { 'Return to stock': 'Available', 'Send for repair': 'Under Repair', 'Hold for data removal': 'On Hold' };
export const STATUSES = ['Pending', 'Completed', 'Rejected', 'Cancelled'];

function join(s, r) {
    const asset = s.assets.find((x) => x.id === r.assetId), p = s.products.find((x) => x.id === asset.productId);
    return {
        id: r.id, assignmentId: r.assignmentId, tag: asset.id, equipment: p.name, serial: asset.serial, holder: holderName(s, r.holderType, r.holderId), holderType: r.holderType,
        reason: r.reason, source: r.source, requestedAt: r.requestedAt, receivedAt: r.receivedAt || '', status: r.status, outcome: r.outcome || '',
        condition: r.inspection ? r.inspection.condition : '', requestedBy: holderName(s, 'employee', r.requestedBy), open: r.status === 'Pending',
        waitingDays: r.status === 'Pending' ? Math.round((new Date(s.today + 'T00:00:00Z') - new Date(r.requestedAt + 'T00:00:00Z')) / 86400000) : 0,
    };
}

export async function listReturns() {
    const s = getState();
    return s.returns.map((r) => join(s, r));
}
export async function returnFacets() { return { reasons: REASONS, statuses: STATUSES, outcomes: Object.keys(OUTCOMES) }; }

export async function returnSummary() {
    const s = getState();
    const rows = s.returns.map((r) => join(s, r));
    const pending = rows.filter((r) => r.open);
    return { pending: pending.length, portal: pending.filter((r) => r.source === 'Employee portal').length, stale: pending.filter((r) => r.waitingDays >= 7).length, completed30: rows.filter((r) => r.status === 'Completed' && r.receivedAt && Math.round((new Date(s.today) - new Date(r.receivedAt)) / 86400000) <= 30).length };
}

/** Active assignments that can have a return requested, plus storage locations for the receiving step. */
export async function returnFormData() {
    const s = getState();
    return {
        today: s.today,
        assignments: s.assignments.filter((a) => a.status === 'active' && !openLock(s, a.assetId)).map((a) => ({ id: a.id, label: assetLabel(s, a.assetId) + ' · held by ' + holderName(s, a.holderType, a.holderId) })),
        locations: s.locations.filter((l) => l.type === 'Storage area').map((l) => ({ id: l.id, name: l.name })),
    };
}

export async function getReturn(id) {
    const s = getState();
    const r = resolveRecord(s.returns, id);
    if (!r) { return null; }
    const asset = s.assets.find((x) => x.id === r.assetId), p = s.products.find((x) => x.id === asset.productId);
    const a = s.assignments.find((x) => x.id === r.assignmentId);
    return {
        row: join(s, r), ret: r, asset, product: p, assignment: a, dataBearing: Boolean(p.dataBearing),
        location: asset.locationId ? s.locations.find((l) => l.id === asset.locationId).name : 'Unknown', returnLocation: r.locationId ? (s.locations.find((l) => l.id === r.locationId) || {}).name : '',
        receivedBy: r.receivedBy ? holderName(s, 'employee', r.receivedBy) : '', locations: s.locations.filter((l) => l.type === 'Storage area').map((l) => ({ id: l.id, name: l.name })), today: s.today,
    };
}

export async function createReturn(v) {
    const me = getActor();
    const byEmployee = Boolean(me && me.roleId === 'employee');
    requireCap(byEmployee ? 'returns.request.own' : 'returns.process');
    return transact((d) => {
        const a = d.assignments.find((x) => x.id === v.assignmentId);
        if (!a || a.status !== 'active') { throw new FormError({ assignmentId: 'Choose an active assignment.' }); }
        if (byEmployee && !(a.holderType === 'employee' && a.holderId === me.id)) { throw new FormError({ assignmentId: 'You can only request the return of equipment assigned to you.' }); }
        const lock = openLock(d, a.assetId);
        if (lock) { throw new FormError({ assignmentId: lock }); }
        const errs = {};
        if (!REASONS.includes(v.reason)) { errs.reason = 'Choose a reason.'; }
        if (v.reason === 'Other' && !String(v.notes || '').trim()) { errs.notes = 'Describe the reason.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const actor = getActor();
        const id = nextRef(d.returns, 'RET-');
        d.returns.push({
            id, assignmentId: a.id, assetId: a.assetId, holderType: a.holderType, holderId: a.holderId, reason: v.reason, notes: (v.notes || '').trim(), source: byEmployee ? 'Employee' : 'IT staff', preferredDate: v.preferredDate || '', requestedAt: d.today,
            requestedBy: actor ? actor.id : null, status: 'Pending', receivedAt: null, receivedBy: null, inspection: null, outcome: '', locationId: null,
            events: [event(d.today, 'Requested', actor ? actor.name : 'System', v.reason)],
        });
        audit(d, { action: 'Return requested', module: 'Returns', record: id + ' · ' + assetLabel(d, a.assetId), after: { reason: v.reason, holder: holderName(d, a.holderType, a.holderId) } });
        if (byEmployee) { pushNotice(d, { toRole: 'it_staff', type: 'return', category: 'pending', priority: 'normal', eventKey: 'return.requested:' + id, referenceType: 'return', referenceId: id, text: me.name + ' requested to return ' + assetLabel(d, a.assetId), path: maskedHref('/returns', id) }); }
        return id;
    });
}

/** Receive and inspect the item. Closes the assignment and updates the asset. */
export async function completeReturn(id, v) {
    requireCap('returns.process');
    return transact((d) => {
        const r = d.returns.find((x) => x.id === id);
        if (!r) { throw new Error('Return not found.'); }
        if (r.status !== 'Pending') { throw new Error(r.id + ' is already ' + r.status.toLowerCase() + '.'); }
        const asset = d.assets.find((x) => x.id === r.assetId), p = d.products.find((x) => x.id === asset.productId);
        const asg = d.assignments.find((x) => x.id === r.assignmentId);
        if (!asg || asg.status !== 'active') { throw new Error('The assignment is no longer active.'); }
        const errs = {};
        if (!CONDITIONS.includes(v.condition)) { errs.condition = 'Choose the condition.'; }
        if (!(v.outcome in OUTCOMES)) { errs.outcome = 'Choose what happens to the item.'; }
        if (!d.locations.some((l) => l.id === v.locationId && l.type === 'Storage area')) { errs.locationId = 'Choose where the item is stored.'; }
        if (p.dataBearing && v.outcome === 'Return to stock' && !v.dataWiped) { errs.outcome = 'This device can store data. Confirm data removal, or choose “Hold for data removal”.'; }
        if (v.outcome === 'Send for repair' && !String(v.notes || '').trim()) { errs.notes = 'Describe the fault for the repair.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const actor = getActor();
        const status = OUTCOMES[v.outcome];
        r.status = 'Completed'; r.receivedAt = d.today; r.receivedBy = actor ? actor.id : null; r.outcome = v.outcome; r.locationId = v.locationId;
        r.inspection = { condition: v.condition, accessoriesComplete: Boolean(v.accessoriesComplete), dataWiped: p.dataBearing ? Boolean(v.dataWiped) : null, notes: (v.notes || '').trim() };
        r.events.push(event(d.today, 'Completed', actor ? actor.name : 'System', 'Received · ' + v.outcome));
        asg.status = 'closed'; asg.endDate = d.today; asg.endReason = 'Returned';
        const before = { status: asset.status, location: asset.locationId, condition: asset.condition };
        asset.status = status; asset.locationId = v.locationId; asset.condition = v.condition;
        audit(d, { action: 'Return completed', module: 'Returns', record: r.id + ' · ' + assetLabel(d, asset.id), before, after: { status, location: v.locationId, condition: v.condition, outcome: v.outcome } });
        if (r.holderType === 'employee') { pushNotice(d, { toId: r.holderId, type: 'return', category: 'success', priority: 'normal', eventKey: 'return.completed:' + r.id, referenceType: 'return', referenceId: r.id, text: r.id + ' was received and checked in by IT.', path: maskedHref('/returns', r.id), employeePath: '/return-requests' }); }
        return { status, assetId: asset.id };
    });
}

async function close(id, status, note, action) {
    return transact((d) => {
        const r = d.returns.find((x) => x.id === id);
        if (!r) { throw new Error('Return not found.'); }
        const me0 = getActor();
        if (status === 'Cancelled' && me0 && me0.roleId === 'employee') { requireCap('returns.request.own'); if (r.holderId !== me0.id) { throw new Error('You can only cancel your own return requests.'); } } else { requireCap('returns.process'); }
        if (r.status !== 'Pending') { throw new Error(r.id + ' is already ' + r.status.toLowerCase() + '.'); }
        if (!String(note || '').trim()) { throw new FormError({ note: 'Please give a reason.' }); }
        const actor = getActor();
        r.status = status; r.events.push(event(d.today, status, actor ? actor.name : 'System', note.trim()));
        audit(d, { action, module: 'Returns', record: r.id + ' · ' + assetLabel(d, r.assetId), after: { status, reason: note.trim() } });
    });
}
export const rejectReturn = (id, note) => close(id, 'Rejected', note, 'Return rejected');
export const cancelReturn = (id, note) => close(id, 'Cancelled', note, 'Return cancelled');
