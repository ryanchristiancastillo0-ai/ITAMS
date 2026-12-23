/*
 * Retirement: taking equipment out of service for good. Proposed -> Approved (administrator) -> Completed, or Rejected / Cancelled.
 * Devices that can store data cannot be completed until secure data removal is confirmed. Completing sets the asset to Retired.
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { nextRef, holderName, openLock, assetLabel, event } from './txCommon.js';
import { requireCap } from './access.js';
import { pushNotice } from './notificationService.js';
import { resolveRecord, maskedHref } from '../core/idMask.js';

export const REASONS = ['End of life', 'Beyond economic repair', 'Obsolete', 'Damaged', 'Lost – written off'];
export const METHODS = ['Recycle', 'Disposal', 'Donation', 'Sale', 'Return to vendor'];
export const STATUSES = ['Proposed', 'Approved', 'Completed', 'Rejected', 'Cancelled'];
const OPEN = ['Proposed', 'Approved'];
const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

/** Straight-line book value over 5 years (never below 0). */
export const bookValue = (asset, today) => Math.max(0, Math.round(asset.unitCost * (1 - Math.max(0, days(asset.purchaseDate, today) / 365) / 5)));

function join(s, r) {
    const asset = s.assets.find((x) => x.id === r.assetId), p = s.products.find((x) => x.id === asset.productId);
    return {
        id: r.id, tag: asset.id, equipment: p.name, serial: asset.serial, category: s.categories.find((c) => c.id === p.categoryId).name, reason: r.reason, method: r.method, status: r.status,
        proposedAt: r.proposedAt, completedAt: r.completedAt || '', proposedBy: holderName(s, 'employee', r.proposedBy), bookValue: r.bookValue, dataBearing: Boolean(p.dataBearing), open: OPEN.includes(r.status),
        dataWiped: r.dataWiped, ageYears: Math.round((days(asset.purchaseDate, s.today) / 365) * 10) / 10,
    };
}

export async function listRetirements() { const s = getState(); return s.retirements.map((r) => join(s, r)); }
export async function retirementFacets() { return { reasons: REASONS, methods: METHODS, statuses: STATUSES }; }
export async function retirementSummary() {
    const s = getState();
    const rows = s.retirements.map((r) => join(s, r));
    return {
        proposed: rows.filter((r) => r.status === 'Proposed').length, approved: rows.filter((r) => r.status === 'Approved').length, retired: s.assets.filter((a) => a.status === 'Retired').length,
        dataPending: rows.filter((r) => r.open && r.dataBearing).length, writtenOff: rows.filter((r) => r.status === 'Completed').reduce((n, r) => n + r.bookValue, 0),
    };
}

export async function retirementFormData() {
    const s = getState();
    const prod = new Map(s.products.map((p) => [p.id, p]));
    return {
        today: s.today,
        assets: s.assets.filter((a) => ['Available', 'On Hold', 'Lost'].includes(a.status) && !a.archivedAt && !openLock(s, a.id)).map((a) => ({ id: a.id, label: a.id + ' · ' + prod.get(a.productId).name + ' · ' + a.status + (prod.get(a.productId).dataBearing ? ' · data-bearing' : ''), bookValue: bookValue(a, s.today) })).sort((x, y) => x.id.localeCompare(y.id)),
    };
}

export async function getRetirement(id) {
    const s = getState();
    const r = resolveRecord(s.retirements, id);
    if (!r) { return null; }
    const asset = s.assets.find((x) => x.id === r.assetId), p = s.products.find((x) => x.id === asset.productId);
    return {
        row: join(s, r), retirement: r, asset, product: p, approvedBy: r.approvedBy ? holderName(s, 'employee', r.approvedBy) : '', cost: asset.unitCost,
        location: asset.locationId ? s.locations.find((l) => l.id === asset.locationId).name : 'Unknown', repairs: s.repairs.filter((x) => x.assetId === asset.id), today: s.today,
    };
}

export async function proposeRetirement(v) {
    requireCap('retirement.propose');
    return transact((d) => {
        const errs = {};
        const asset = d.assets.find((x) => x.id === v.assetId);
        if (!asset) { throw new FormError({ assetId: 'Choose an asset.' }); }
        if (asset.status === 'Assigned') { throw new FormError({ assetId: asset.id + ' is assigned. Return it first.' }); }
        if (!['Available', 'On Hold', 'Lost'].includes(asset.status)) { throw new FormError({ assetId: asset.id + ' is ' + asset.status.toLowerCase() + ' and cannot be retired.' }); }
        const lock = openLock(d, asset.id);
        if (lock) { throw new FormError({ assetId: lock }); }
        if (!REASONS.includes(v.reason)) { errs.reason = 'Choose a reason.'; }
        if (!METHODS.includes(v.method)) { errs.method = 'Choose how it will be disposed of.'; }
        if (v.reason === 'Damaged' && !String(v.notes || '').trim()) { errs.notes = 'Describe the damage.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const actor = getActor();
        const id = nextRef(d.retirements, 'RTR-');
        d.retirements.push({ id, assetId: asset.id, reason: v.reason, method: v.method, proposedBy: actor ? actor.id : null, proposedAt: d.today, status: 'Proposed', approvedBy: null, approvedAt: null, completedAt: null,
            dataWiped: null, certificateRef: '', notes: (v.notes || '').trim(), bookValue: bookValue(asset, d.today), events: [event(d.today, 'Proposed', actor ? actor.name : 'System', v.reason)] });
        audit(d, { action: 'Retirement proposed', module: 'Retirement', record: id + ' · ' + assetLabel(d, asset.id), after: { reason: v.reason, method: v.method } });
        pushNotice(d, { toRole: 'admin', type: 'retirement', category: 'pending', priority: 'normal', eventKey: 'retirement.proposed:' + id, referenceType: 'retirement', referenceId: id, text: id + ' retirement proposal needs your decision', path: maskedHref('/maintenance/retirement', id) });
        return id;
    });
}

function open(d, id, allowed) {
    const r = d.retirements.find((x) => x.id === id);
    if (!r) { throw new Error('Retirement not found.'); }
    if (!allowed.includes(r.status)) { throw new Error(r.id + ' is ' + r.status.toLowerCase() + ' and cannot be changed this way.'); }
    return r;
}
const who = () => { const a = getActor(); return a ? a.name : 'System'; };

export async function approveRetirement(id) {
    requireCap('retirement.approve');
    return transact((d) => {
        const r = open(d, id, ['Proposed']);
        const actor = getActor();
        if (actor && r.proposedBy === actor.id) { throw new Error('You proposed this retirement, so a different administrator must approve it.'); }
        r.status = 'Approved'; r.approvedBy = actor ? actor.id : null; r.approvedAt = d.today; r.events.push(event(d.today, 'Approved', who()));
        pushNotice(d, { toId: r.proposedBy, type: 'retirement', category: 'success', priority: 'normal', eventKey: 'retirement.approved:' + r.id, referenceType: 'retirement', referenceId: r.id, text: r.id + ' was approved. It can now be completed.', path: maskedHref('/maintenance/retirement', r.id) });
        audit(d, { action: 'Retirement approved', module: 'Retirement', record: r.id + ' · ' + assetLabel(d, r.assetId), after: { status: 'Approved' } });
    });
}

async function end(id, status, note, action, allowed) {
    requireCap(status === 'Rejected' ? 'retirement.approve' : 'retirement.propose');
    return transact((d) => {
        const r = open(d, id, allowed);
        if (!String(note || '').trim()) { throw new FormError({ note: 'Please give a reason.' }); }
        r.status = status; r.events.push(event(d.today, status, who(), note.trim()));
        audit(d, { action, module: 'Retirement', record: r.id + ' · ' + assetLabel(d, r.assetId), after: { status, reason: note.trim() } });
    });
}
export const rejectRetirement = (id, note) => end(id, 'Rejected', note, 'Retirement rejected', ['Proposed']);
export const cancelRetirement = (id, note) => end(id, 'Cancelled', note, 'Retirement cancelled', ['Proposed', 'Approved']);

/** Final step: the equipment has been disposed of. Sets the asset to Retired. */
export async function completeRetirement(id, v) {
    requireCap('retirement.propose');
    return transact((d) => {
        const r = open(d, id, ['Approved']);
        const asset = d.assets.find((x) => x.id === r.assetId), p = d.products.find((x) => x.id === asset.productId);
        const errs = {};
        if (p.dataBearing && !v.dataWiped) { errs.dataWiped = 'Confirm that data was securely removed before disposal.'; }
        if (p.dataBearing && !String(v.certificateRef || '').trim()) { errs.certificateRef = 'Enter the data-removal certificate or ticket number.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const before = asset.status;
        asset.status = 'Retired';
        r.status = 'Completed'; r.completedAt = d.today; r.dataWiped = p.dataBearing ? true : null; r.certificateRef = (v.certificateRef || '').trim(); if (v.notes) { r.notes = (r.notes ? r.notes + ' · ' : '') + v.notes.trim(); }
        r.events.push(event(d.today, 'Completed', who(), r.method + (r.certificateRef ? ' · certificate ' + r.certificateRef : '')));
        audit(d, { action: 'Equipment retired', module: 'Retirement', record: r.id + ' · ' + assetLabel(d, asset.id), before: { status: before }, after: { status: 'Retired', method: r.method } });
    });
}
