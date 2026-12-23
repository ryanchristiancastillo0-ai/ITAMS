/*
 * Repairs: Requested -> In Progress <-> Awaiting Parts -> Completed (repaired) or Unrepairable. Cancelled while open.
 * Opening a repair puts the asset "Under Repair" (ending its assignment if it was in use); completing it restores the asset.
 * A "Warranty claim" is a repair covered by the manufacturer/supplier warranty and needs active coverage.
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { nextRef, holderName, openLock, assetLabel, event, OPEN_REPAIR } from './txCommon.js';
import { requireCap } from './access.js';
import { resolveRecord, resolveId } from '../core/idMask.js';

export const TYPES = ['Internal', 'Vendor', 'Warranty claim'];
export const STATUSES = ['Requested', 'In Progress', 'Awaiting Parts', 'Completed', 'Unrepairable', 'Cancelled'];
export const PROGRESS = ['Requested', 'In Progress', 'Awaiting Parts'];
const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

function join(s, r) {
    const asset = s.assets.find((x) => x.id === r.assetId), p = s.products.find((x) => x.id === asset.productId);
    const open = OPEN_REPAIR.includes(r.status);
    return {
        id: r.id, tag: asset.id, equipment: p.name, serial: asset.serial, type: r.type, vendor: r.vendorId ? (s.suppliers.find((x) => x.id === r.vendorId) || {}).name || '—' : 'In-house', fault: r.fault, status: r.status,
        openedAt: r.openedAt, expectedDate: r.expectedDate || '', completedAt: r.completedAt || '', estimate: r.estimate || 0, finalCost: r.finalCost, cost: r.finalCost !== null && r.finalCost !== undefined ? r.finalCost : r.estimate || 0,
        technician: r.openedBy ? holderName(s, 'employee', r.openedBy) : '', incidentId: r.incidentId || '', open, overdue: open && r.expectedDate && r.expectedDate < s.today, ageDays: open ? days(r.openedAt, s.today) : days(r.openedAt, r.completedAt || s.today),
    };
}

export async function listRepairs() { const s = getState(); return s.repairs.map((r) => join(s, r)); }
export async function repairFacets() { const s = getState(); return { types: TYPES, statuses: STATUSES, vendors: ['In-house', ...s.suppliers.map((x) => x.name)] }; }
export async function repairSummary() {
    const s = getState();
    const rows = s.repairs.map((r) => join(s, r));
    const open = rows.filter((r) => r.open);
    const spent = rows.filter((r) => r.finalCost !== null && r.finalCost !== undefined && r.completedAt && days(r.completedAt, s.today) <= 90).reduce((n, r) => n + r.finalCost, 0);
    return { open: open.length, parts: open.filter((r) => r.status === 'Awaiting Parts').length, overdue: open.filter((r) => r.overdue).length, estimate: open.reduce((n, r) => n + r.estimate, 0), spent90: spent };
}

export async function repairFormData() {
    const s = getState();
    return {
        today: s.today,
        assets: s.assets.filter((a) => ['Available', 'On Hold', 'Assigned'].includes(a.status) && !a.archivedAt && !openLock(s, a.id)).map((a) => {
            const asg = a.status === 'Assigned' ? s.assignments.find((x) => x.assetId === a.id && x.status === 'active') : null;
            return { id: a.id, warrantyEnd: a.warrantyEnd, label: a.id + ' · ' + s.products.find((p) => p.id === a.productId).name + ' · ' + (asg ? 'held by ' + holderName(s, asg.holderType, asg.holderId) : a.status) };
        }).sort((x, y) => x.id.localeCompare(y.id)),
        vendors: s.suppliers.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name })),
        incidents: s.incidents.filter((i) => i.status === 'Open' || i.status === 'In Progress').map((i) => ({ id: i.id, assetId: i.assetId, label: i.id + ' · ' + i.assetId + ' · ' + i.description.slice(0, 50) })),
        locations: s.locations.filter((l) => l.type === 'Storage area').map((l) => ({ id: l.id, name: l.name })),
    };
}

export async function getRepair(id) {
    const s = getState();
    const r = resolveRecord(s.repairs, id);
    if (!r) { return null; }
    const asset = s.assets.find((x) => x.id === r.assetId), p = s.products.find((x) => x.id === asset.productId);
    return {
        row: join(s, r), repair: r, asset, product: p, incident: r.incidentId ? s.incidents.find((i) => i.id === r.incidentId) : null,
        warrantyActive: asset.warrantyEnd >= s.today, location: asset.locationId ? s.locations.find((l) => l.id === asset.locationId).name : 'Unknown',
        locations: s.locations.filter((l) => l.type === 'Storage area').map((l) => ({ id: l.id, name: l.name })), today: s.today,
    };
}

/** Everything maintenance knows about one asset (for its Maintenance history tab). */
export async function assetMaintenance(tag) {
    const s = getState();
    const id = resolveId(s.assets, tag) || tag;
    return {
        incidents: s.incidents.filter((i) => i.assetId === id).sort((a, b) => b.reportedAt.localeCompare(a.reportedAt)),
        repairs: s.repairs.filter((r) => r.assetId === id).sort((a, b) => b.openedAt.localeCompare(a.openedAt)),
        retirements: s.retirements.filter((r) => r.assetId === id).sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)),
    };
}

export async function createRepair(v) {
    requireCap('repairs.manage');
    return transact((d) => {
        const errs = {};
        const asset = d.assets.find((x) => x.id === v.assetId);
        if (!asset) { throw new FormError({ assetId: 'Choose an asset.' }); }
        if (!['Available', 'On Hold', 'Assigned'].includes(asset.status)) { throw new FormError({ assetId: asset.id + ' is ' + asset.status.toLowerCase() + ' and cannot be sent for repair.' }); }
        const lock = openLock(d, asset.id);
        if (lock) { throw new FormError({ assetId: lock }); }
        if (!TYPES.includes(v.type)) { errs.type = 'Choose the repair type.'; }
        if (v.type !== 'Internal' && !d.suppliers.some((x) => x.id === v.vendorId && x.active)) { errs.vendorId = 'Choose the vendor or supplier.'; }
        if (v.type === 'Warranty claim' && asset.warrantyEnd < d.today) { errs.type = 'The warranty ended on ' + asset.warrantyEnd + '. Choose a vendor repair instead.'; }
        if (!String(v.fault || '').trim()) { errs.fault = 'Describe the fault.'; }
        if (v.estimate !== null && v.estimate !== undefined && !(v.estimate >= 0)) { errs.estimate = 'Enter 0 or more.'; }
        if (v.expectedDate && v.expectedDate < d.today) { errs.expectedDate = 'The expected date cannot be in the past.'; }
        let inc = null;
        if (v.incidentId) {
            inc = d.incidents.find((i) => i.id === v.incidentId);
            if (!inc || inc.assetId !== asset.id || !(inc.status === 'Open' || inc.status === 'In Progress')) { errs.incidentId = 'That incident is not open for this asset.'; }
        }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const actor = getActor();
        const id = nextRef(d.repairs, 'REP-');
        const prev = asset.status;
        if (prev === 'Assigned') {
            const asg = d.assignments.find((x) => x.assetId === asset.id && x.status === 'active');
            if (asg) { asg.status = 'closed'; asg.endDate = d.today; asg.endReason = 'Sent for repair'; }
        }
        asset.status = 'Under Repair';
        d.repairs.push({ id, assetId: asset.id, incidentId: inc ? inc.id : null, type: v.type, vendorId: v.type === 'Internal' ? null : v.vendorId, fault: v.fault.trim(), status: 'Requested', openedAt: d.today, openedBy: actor ? actor.id : null,
            expectedDate: v.expectedDate || '', estimate: v.estimate || 0, finalCost: null, completedAt: null, outcome: '', conditionAfter: '', notes: '', previousStatus: prev === 'Assigned' ? 'Available' : prev,
            events: [event(d.today, 'Requested', actor ? actor.name : 'System', v.fault.trim())] });
        if (inc) {
            inc.repairId = id;
            if (inc.status === 'Open') { inc.status = 'In Progress'; inc.assignedTo = actor ? actor.id : null; }
            inc.events.push(event(d.today, 'In Progress', actor ? actor.name : 'System', 'Repair ' + id + ' opened'));
        }
        audit(d, { action: 'Repair opened', module: 'Repairs', record: id + ' · ' + assetLabel(d, asset.id), before: { status: prev }, after: { status: 'Under Repair', type: v.type } });
        return id;
    });
}

function open(d, id) {
    const r = d.repairs.find((x) => x.id === id);
    if (!r) { throw new Error('Repair not found.'); }
    if (!OPEN_REPAIR.includes(r.status)) { throw new Error(r.id + ' is already ' + r.status.toLowerCase() + '.'); }
    return r;
}
const who = () => { const a = getActor(); return a ? a.name : 'System'; };

/** Move the repair along: status, expected date and estimate, with a note in its activity. */
export async function updateRepair(id, v) {
    requireCap('repairs.manage');
    return transact((d) => {
        const r = open(d, id);
        const errs = {};
        if (!PROGRESS.includes(v.status)) { errs.status = 'Choose a status.'; }
        if (v.status === 'Awaiting Parts' && !String(v.note || '').trim()) { errs.note = 'Say which part is awaited.'; }
        if (v.estimate !== null && v.estimate !== undefined && !(v.estimate >= 0)) { errs.estimate = 'Enter 0 or more.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const changed = [];
        if (v.status !== r.status) { changed.push(r.status + ' → ' + v.status); }
        if (v.expectedDate && v.expectedDate !== r.expectedDate) { changed.push('expected ' + v.expectedDate); r.expectedDate = v.expectedDate; }
        if (v.estimate !== null && v.estimate !== undefined && v.estimate !== r.estimate) { changed.push('estimate updated'); r.estimate = v.estimate; }
        if (!changed.length && !String(v.note || '').trim()) { throw new FormError({}, 'Nothing was changed.'); }
        r.status = v.status;
        r.events.push(event(d.today, v.status, who(), [String(v.note || '').trim(), changed.join(', ')].filter(Boolean).join(' · ')));
        audit(d, { action: 'Repair updated', module: 'Repairs', record: r.id + ' · ' + assetLabel(d, r.assetId), after: { status: v.status } });
    });
}

export async function completeRepair(id, v) {
    requireCap('repairs.manage');
    return transact((d) => {
        const r = open(d, id);
        const asset = d.assets.find((x) => x.id === r.assetId);
        const errs = {};
        const repaired = v.outcome === 'Repaired';
        if (!repaired && v.outcome !== 'Unrepairable') { errs.outcome = 'Choose the outcome.'; }
        if (!(v.finalCost >= 0) || v.finalCost === null) { errs.finalCost = 'Enter the final cost (0 if free).'; }
        if (repaired && !['New', 'Good', 'Fair', 'Poor'].includes(v.conditionAfter)) { errs.conditionAfter = 'Choose the condition.'; }
        if (repaired && !d.locations.some((l) => l.id === v.locationId && l.type === 'Storage area')) { errs.locationId = 'Choose where it is stored.'; }
        if (!repaired && !String(v.notes || '').trim()) { errs.notes = 'Explain why it cannot be repaired.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        r.status = repaired ? 'Completed' : 'Unrepairable'; r.outcome = v.outcome; r.finalCost = v.finalCost; r.completedAt = d.today; r.conditionAfter = repaired ? v.conditionAfter : 'Poor'; r.notes = (v.notes || '').trim();
        r.events.push(event(d.today, r.status, who(), repaired ? 'Repaired' + (r.notes ? ' · ' + r.notes : '') : r.notes));
        const before = asset.status;
        if (repaired) { asset.status = 'Available'; asset.locationId = v.locationId; asset.condition = v.conditionAfter; } else { asset.status = 'On Hold'; asset.condition = 'Poor'; }
        const inc = r.incidentId ? d.incidents.find((i) => i.id === r.incidentId) : null;
        if (inc && (inc.status === 'Open' || inc.status === 'In Progress')) {
            inc.status = 'Resolved'; inc.resolvedAt = d.today; inc.resolution = repaired ? 'Repaired (' + r.id + ')' : 'Unrepairable (' + r.id + ')';
            inc.events.push(event(d.today, 'Resolved', who(), inc.resolution));
        }
        audit(d, { action: repaired ? 'Repair completed' : 'Marked unrepairable', module: 'Repairs', record: r.id + ' · ' + assetLabel(d, asset.id), before: { status: before }, after: { status: asset.status, cost: v.finalCost } });
        return { status: asset.status, repaired };
    });
}

export async function cancelRepair(id, note) {
    requireCap('repairs.manage');
    return transact((d) => {
        const r = open(d, id);
        if (!String(note || '').trim()) { throw new FormError({ note: 'Please give a reason.' }); }
        const asset = d.assets.find((x) => x.id === r.assetId);
        asset.status = r.previousStatus || 'Available';
        r.status = 'Cancelled'; r.events.push(event(d.today, 'Cancelled', who(), note.trim()));
        const inc = r.incidentId ? d.incidents.find((i) => i.id === r.incidentId) : null;
        if (inc && inc.repairId === r.id) { inc.repairId = null; inc.events.push(event(d.today, inc.status, who(), 'Repair ' + r.id + ' was cancelled')); }
        audit(d, { action: 'Repair cancelled', module: 'Repairs', record: r.id + ' · ' + assetLabel(d, asset.id), after: { status: asset.status, reason: note.trim() } });
    });
}
