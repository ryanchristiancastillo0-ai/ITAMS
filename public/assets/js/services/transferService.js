/*
 * Transfers. Location transfers move equipment that is not assigned between locations; holder transfers hand equipment
 * that is in use from one holder to another. Workflow: Pending -> Approved -> Completed (or Rejected / Cancelled).
 * Completing a holder transfer closes the old assignment and opens the new one in the same commit.
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { DEPT_FLOOR, addDays } from '../mock/seed.js';
import { nextRef, holderName, holderDepartment, openLock, assetLabel, event } from './txCommon.js';
import { requireCap } from './access.js';
import { resolveRecord } from '../core/idMask.js';

export const TYPES = ['Location', 'Holder'];
export const STATUSES = ['Pending', 'Approved', 'In Transit', 'Completed', 'Rejected', 'Cancelled'];

/** Approved location transfers read as "In Transit" (the equipment is on its way). */
export const displayStatus = (t) => (t.status === 'Approved' && t.type === 'Location' ? 'In Transit' : t.status);

function join(s, t) {
    const asset = s.assets.find((x) => x.id === t.assetId), p = s.products.find((x) => x.id === asset.productId);
    const loc = (id) => (id ? (s.locations.find((l) => l.id === id) || {}).name || '—' : '—');
    const from = t.type === 'Location' ? loc(t.fromLocationId) : holderName(s, t.fromHolderType, t.fromHolderId);
    const to = t.type === 'Location' ? loc(t.toLocationId) : holderName(s, t.toHolderType, t.toHolderId);
    return {
        id: t.id, type: t.type, tag: asset.id, equipment: p.name, serial: asset.serial, from, to, reason: t.reason, requestedAt: t.requestedAt, expectedDate: t.expectedDate || '', completedAt: t.completedAt || '',
        status: displayStatus(t), rawStatus: t.status, requestedBy: holderName(s, 'employee', t.requestedBy), open: t.status === 'Pending' || t.status === 'Approved',
        late: (t.status === 'Pending' || t.status === 'Approved') && t.expectedDate && t.expectedDate < s.today,
    };
}

export async function listTransfers() {
    const s = getState();
    return s.transfers.map((t) => join(s, t));
}
export async function transferFacets() { return { types: TYPES, statuses: STATUSES }; }

export async function transferSummary() {
    const s = getState();
    const rows = s.transfers.map((t) => join(s, t));
    return {
        pending: rows.filter((r) => r.rawStatus === 'Pending').length, transit: rows.filter((r) => r.rawStatus === 'Approved').length, late: rows.filter((r) => r.late).length,
        completed30: rows.filter((r) => r.rawStatus === 'Completed' && r.completedAt && (new Date(s.today) - new Date(r.completedAt)) / 86400000 <= 30).length,
    };
}

export async function transferFormData() {
    const s = getState();
    const prod = new Map(s.products.map((p) => [p.id, p]));
    const loc = (id) => (id ? (s.locations.find((l) => l.id === id) || {}).name : 'Unknown');
    const activeAsg = new Map(s.assignments.filter((a) => a.status === 'active').map((a) => [a.assetId, a]));
    return {
        today: s.today,
        free: s.assets.filter((a) => a.status === 'Available' && a.locationId && !a.archivedAt && !openLock(s, a.id)).map((a) => ({ id: a.id, locationId: a.locationId, label: a.id + ' · ' + prod.get(a.productId).name + ' · at ' + loc(a.locationId) })),
        held: s.assets.filter((a) => activeAsg.has(a.id) && !openLock(s, a.id)).map((a) => ({ id: a.id, label: a.id + ' · ' + prod.get(a.productId).name + ' · held by ' + holderName(s, activeAsg.get(a.id).holderType, activeAsg.get(a.id).holderId) })),
        locations: s.locations.filter((l) => l.type !== 'Site').map((l) => ({ id: l.id, name: l.name })),
        employees: s.employees.filter((e) => e.status === 'active').map((e) => ({ id: e.id, name: e.name })),
        departments: s.departments.filter((d) => d.active).map((d) => ({ id: d.id, name: d.name })),
    };
}

export async function getTransfer(id) {
    const s = getState();
    const t = resolveRecord(s.transfers, id);
    if (!t) { return null; }
    const asset = s.assets.find((x) => x.id === t.assetId), p = s.products.find((x) => x.id === asset.productId);
    return {
        row: join(s, t), transfer: t, asset, product: p, assetStatus: asset.status,
        currentLocation: asset.locationId ? s.locations.find((l) => l.id === asset.locationId).name : 'Unknown',
        toContact: t.toContactId ? holderName(s, 'employee', t.toContactId) : '', newAssignmentId: t.newAssignmentId || '', today: s.today,
    };
}

export async function createTransfer(v) {
    requireCap('assignments.transfer');
    return transact((d) => {
        const errs = {};
        const asset = d.assets.find((x) => x.id === v.assetId);
        if (!asset) { throw new FormError({ assetId: 'Choose an asset.' }); }
        const lock = openLock(d, asset.id);
        if (lock) { throw new FormError({ assetId: lock }); }
        if (!String(v.reason || '').trim()) { errs.reason = 'Give a reason for the transfer.'; }
        if (v.expectedDate && v.expectedDate < d.today) { errs.expectedDate = 'The expected date cannot be in the past.'; }
        const actor = getActor();
        const base = { id: nextRef(d.transfers, 'TRF-'), type: v.type, assetId: asset.id, reason: v.reason.trim(), requestedBy: actor ? actor.id : null, requestedAt: d.today, expectedDate: v.expectedDate || '', status: 'Pending', completedAt: null, events: [event(d.today, 'Requested', actor ? actor.name : 'System', v.reason.trim())] };
        if (v.type === 'Location') {
            if (asset.status !== 'Available') { errs.assetId = asset.id + ' is ' + asset.status.toLowerCase() + '. Only available equipment can move between locations.'; }
            if (!d.locations.some((l) => l.id === v.toLocationId && l.type !== 'Site')) { errs.toLocationId = 'Choose the destination.'; }
            else if (v.toLocationId === asset.locationId) { errs.toLocationId = 'The equipment is already there.'; }
            if (Object.keys(errs).length) { throw new FormError(errs); }
            Object.assign(base, { fromLocationId: asset.locationId, toLocationId: v.toLocationId });
        } else {
            const asg = d.assignments.find((a) => a.assetId === asset.id && a.status === 'active');
            if (!asg) { errs.assetId = asset.id + ' is not assigned to anyone.'; }
            const dept = v.toHolderType === 'department';
            if (asg && (dept ? d.departments.some((x) => x.id === v.toDepartmentId && x.active) : d.employees.some((x) => x.id === v.toEmployeeId && x.status === 'active')) === false) { errs[dept ? 'toDepartmentId' : 'toEmployeeId'] = dept ? 'Choose a department.' : 'Choose an active employee.'; }
            if (asg && dept && !d.employees.some((x) => x.id === v.toContactId && x.status === 'active')) { errs.toContactId = 'A shared department needs a contact person.'; }
            const toId = dept ? v.toDepartmentId : v.toEmployeeId;
            if (asg && toId && asg.holderType === (dept ? 'department' : 'employee') && asg.holderId === toId) { errs[dept ? 'toDepartmentId' : 'toEmployeeId'] = 'That is already the current holder.'; }
            if (Object.keys(errs).length) { throw new FormError(errs); }
            Object.assign(base, { assignmentId: asg.id, fromHolderType: asg.holderType, fromHolderId: asg.holderId, toHolderType: dept ? 'department' : 'employee', toHolderId: toId, toContactId: dept ? v.toContactId : null });
        }
        d.transfers.push(base);
        audit(d, { action: 'Transfer requested', module: 'Transfers', record: base.id + ' · ' + assetLabel(d, asset.id), after: { type: v.type, reason: base.reason } });
        return base.id;
    });
}

function open(d, id, allowed) {
    const t = d.transfers.find((x) => x.id === id);
    if (!t) { throw new Error('Transfer not found.'); }
    if (!allowed.includes(t.status)) { throw new Error(t.id + ' is ' + t.status.toLowerCase() + ' and cannot be changed this way.'); }
    return t;
}
const who = () => { const a = getActor(); return a ? a.name : 'System'; };

export async function approveTransfer(id, note = '') {
    requireCap('assignments.transfer');
    return transact((d) => {
        const t = open(d, id, ['Pending']);
        const me = getActor();
        if (me && t.requestedBy === me.id) { throw new Error('You requested this transfer, so someone else must approve it.'); }
        t.status = 'Approved'; t.events.push(event(d.today, 'Approved', who(), note));
        audit(d, { action: 'Transfer approved', module: 'Transfers', record: t.id + ' · ' + assetLabel(d, t.assetId), after: { status: 'Approved' } });
    });
}

async function end(id, status, note, action) {
    requireCap('assignments.transfer');
    return transact((d) => {
        const t = open(d, id, ['Pending', 'Approved']);
        if (!String(note || '').trim()) { throw new FormError({ note: 'Please give a reason.' }); }
        t.status = status; t.events.push(event(d.today, status, who(), note.trim()));
        audit(d, { action, module: 'Transfers', record: t.id + ' · ' + assetLabel(d, t.assetId), after: { status, reason: note.trim() } });
    });
}
export const rejectTransfer = (id, note) => end(id, 'Rejected', note, 'Transfer rejected');
export const cancelTransfer = (id, note) => end(id, 'Cancelled', note, 'Transfer cancelled');

/** Confirm the equipment arrived (location) or was handed over (holder). Applies the change to the asset. */
export async function completeTransfer(id) {
    requireCap('assignments.transfer');
    return transact((d) => {
        const t = open(d, id, ['Approved']);
        const asset = d.assets.find((x) => x.id === t.assetId);
        let note = '';
        if (t.type === 'Location') {
            if (asset.status !== 'Available') { throw new Error(asset.id + ' is now ' + asset.status.toLowerCase() + ' and can no longer be moved.'); }
            asset.locationId = t.toLocationId;
            note = 'Received at destination';
        } else {
            const old = d.assignments.find((a) => a.id === t.assignmentId);
            if (!old || old.status !== 'active') { throw new Error('The current assignment has already ended. Cancel this transfer.'); }
            if (t.toHolderType === 'employee' && !d.employees.some((e) => e.id === t.toHolderId && e.status === 'active')) { throw new Error('The new holder is no longer active.'); }
            old.status = 'closed'; old.endDate = d.today; old.endReason = 'Transferred';
            const id2 = nextRef(d.assignments, 'ASN-');
            d.assignments.push({
                id: id2, assetId: asset.id, holderType: t.toHolderType, holderId: t.toHolderId, contactId: t.toContactId || null, kind: old.kind, startDate: d.today,
                expectedReturn: old.kind === 'loan' ? (old.expectedReturn && old.expectedReturn > d.today ? old.expectedReturn : addDays(d.today, 30)) : null, acknowledged: false, status: 'active', transferredFrom: old.id,
            });
            const dept = holderDepartment(d, t.toHolderType, t.toHolderId);
            if (dept && (dept.floorId || DEPT_FLOOR[dept.name])) { asset.locationId = dept.floorId || DEPT_FLOOR[dept.name]; }
            t.newAssignmentId = id2;
            note = 'Handed over · new assignment ' + id2;
        }
        t.status = 'Completed'; t.completedAt = d.today; t.events.push(event(d.today, 'Completed', who(), note));
        audit(d, { action: 'Transfer completed', module: 'Transfers', record: t.id + ' · ' + assetLabel(d, asset.id), after: { type: t.type, note } });
        return t.newAssignmentId || '';
    });
}
