/*
 * Physical inventory counts. A count never changes inventory by itself: submitting it produces discrepancy proposals, and only an
 * administrator other than the person who started the count can approve one. Each approval applies its correction atomically.
 */
import { getState, transact, audit, getActor } from './store.js';
import { requireCap } from './access.js';
import { pushNotice } from './notificationService.js';
import { resolveRecord, maskedHref } from '../core/idMask.js';

const pad = (n, w) => String(n).padStart(w, '0');
const maxNo = (arr, prefix) => arr.reduce((m, r) => Math.max(m, parseInt(String(r.id).slice(prefix.length), 10) || 0), 0);
const EXPECTED_STATUSES = ['Available', 'Assigned', 'On Hold', 'Under Repair'];
export const normalizeTag = (t) => String(t || '').trim().toUpperCase();

function expectedAt(s, locationId) {
    return {
        assets: s.assets.filter((a) => a.locationId === locationId && EXPECTED_STATUSES.includes(a.status)).map((a) => a.id),
        supplies: s.supplyBalances.filter((b) => b.locationId === locationId && b.qty > 0).map((b) => ({ productId: b.productId, qty: b.qty })),
    };
}

export async function countFormData() {
    const s = getState();
    const busy = new Set(s.physicalCounts.filter((c) => c.status === 'In Progress' || c.status === 'In Review').map((c) => c.locationId));
    return s.locations.filter((l) => l.type !== 'Site').map((l) => {
        const e = expectedAt(s, l.id);
        return { id: l.id, name: l.name, assets: e.assets.length, supplies: e.supplies.length, busy: busy.has(l.id) };
    }).filter((l) => l.assets + l.supplies > 0 || l.busy);
}

export async function listCounts() {
    const s = getState();
    const loc = new Map(s.locations.map((l) => [l.id, l.name])), emp = new Map(s.employees.map((e) => [e.id, e.name]));
    return s.physicalCounts.map((c) => ({
        id: c.id, location: loc.get(c.locationId), startedAt: c.startedAt, startedBy: emp.get(c.startedBy), status: c.status,
        expected: c.summary ? c.summary.expectedAssets : c.snapshot.assets.length, observed: c.summary ? c.summary.observedAssets : c.observedAssets.length,
        discrepancies: c.proposals.length, pending: c.proposals.filter((p) => p.status === 'Pending').length,
        archived: Boolean(c.archivedAt), archivedAt: c.archivedAt || '', archivedBy: c.archivedBy || '',
    })).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** Soft archive/restore a finished count. Running counts must be cancelled first; the record and its observations are kept. */
export async function archiveCount(id, archived = true) {
    requireCap('inventory.archive');
    const s = getState();
    const c = s.physicalCounts.find((x) => x.id === id);
    if (!c) { throw new Error('Count not found.'); }
    if (archived && c.status === 'In Progress') { throw new Error('Cancel the count before archiving it.'); }
    if (archived ? c.archivedAt : !c.archivedAt) { return id; }
    return transact((d) => {
        const x = d.physicalCounts.find((y) => y.id === id);
        const actor = getActor();
        if (archived) { x.archivedAt = d.today; x.archivedBy = actor ? actor.name : 'System'; }
        else { delete x.archivedAt; delete x.archivedBy; }
        audit(d, { action: archived ? 'Physical count archived' : 'Physical count restored', module: 'Physical Count', record: x.id, after: { archived } });
        return x.id;
    });
}

export async function getCount(id) {
    const s = getState();
    const c = resolveRecord(s.physicalCounts, id);
    if (!c) { return null; }
    const loc = s.locations.find((l) => l.id === c.locationId), emp = new Map(s.employees.map((e) => [e.id, e.name]));
    const prods = new Map(s.products.map((p) => [p.id, p]));
    const assetInfo = (tag) => { const a = s.assets.find((x) => x.id === tag); const p = a && prods.get(a.productId); return a ? { tag: a.id, name: p.name, serial: a.serial, status: a.status } : null; };
    const observedTags = new Set(c.observedAssets.map((o) => o.tag));
    const expected = c.snapshot.assets.map((tag) => ({ ...assetInfo(tag), expected: true, observed: observedTags.has(tag), damaged: (c.observedAssets.find((o) => o.tag === tag) || {}).damaged || false }));
    const extra = c.observedAssets.filter((o) => !c.snapshot.assets.includes(o.tag)).map((o) => ({ ...assetInfo(o.tag), expected: false, observed: true, damaged: o.damaged }));
    return {
        count: c, location: loc.name, startedBy: emp.get(c.startedBy), approvedBy: c.approvedBy ? emp.get(c.approvedBy) : null,
        assets: [...expected, ...extra], supplies: c.snapshot.supplies.map((l) => ({ productId: l.productId, name: prods.get(l.productId).name, unit: prods.get(l.productId).unit, expected: l.qty, counted: c.observedSupplies[l.productId] })),
        duplicates: c.events.filter((e) => e.type === 'Duplicate observation').length,
    };
}

export async function startCount(locationId) {
    requireCap('inventory.adjust.propose');
    const actor = getActor();
    return transact((d) => {
        const loc = d.locations.find((l) => l.id === locationId && l.type !== 'Site');
        if (!loc) { throw new Error('Choose a location to count.'); }
        if (d.physicalCounts.some((c) => c.locationId === locationId && (c.status === 'In Progress' || c.status === 'In Review'))) { throw new Error('A count for ' + loc.name + ' is already open. Finish or cancel it first.'); }
        const snap = expectedAt(d, locationId);
        if (!snap.assets.length && !snap.supplies.length) { throw new Error('Nothing is recorded at ' + loc.name + ', so there is nothing to count.'); }
        const id = 'CNT-' + pad(maxNo(d.physicalCounts, 'CNT-') + 1, 6);
        d.physicalCounts.push({ id, locationId, status: 'In Progress', startedBy: actor.id, startedAt: new Date().toISOString(), completedAt: null, approvedBy: null, summary: null, snapshot: snap, observedAssets: [], observedSupplies: {}, events: [], proposals: [] });
        audit(d, { action: 'Physical count started', module: 'Physical Count', record: id + ' · ' + loc.name, after: { expectedAssets: snap.assets.length, supplyLines: snap.supplies.length } });
        return id;
    });
}

/** Result: 'expected' | 'unexpected' | 'duplicate'. Unknown tags throw and are not recorded. */
export async function recordAsset(id, rawTag, damaged = false) {
    requireCap('inventory.adjust.propose');
    const tag = normalizeTag(rawTag);
    return transact((d) => {
        const c = d.physicalCounts.find((x) => x.id === id);
        if (!c || c.status !== 'In Progress') { throw new Error('This count is no longer open for recording.'); }
        if (!tag) { throw new Error('Enter an asset tag.'); }
        const a = d.assets.find((x) => x.id === tag);
        if (!a) { throw new Error('No asset with tag ' + tag + ' exists.'); }
        const p = d.products.find((x) => x.id === a.productId);
        if (c.observedAssets.some((o) => o.tag === tag)) {
            c.events.push({ type: 'Duplicate observation', tag, at: new Date().toISOString() });
            return { result: 'duplicate', tag, name: p.name };
        }
        c.observedAssets.push({ tag, at: new Date().toISOString(), damaged: Boolean(damaged) });
        return { result: c.snapshot.assets.includes(tag) ? 'expected' : 'unexpected', tag, name: p.name };
    });
}

export async function removeObservation(id, tag) {
    requireCap('inventory.adjust.propose');
    return transact((d) => {
        const c = d.physicalCounts.find((x) => x.id === id);
        if (!c || c.status !== 'In Progress') { throw new Error('This count is no longer open.'); }
        c.observedAssets = c.observedAssets.filter((o) => o.tag !== tag);
    });
}

export async function saveSupplyCounts(id, counts) {
    requireCap('inventory.adjust.propose');
    return transact((d) => {
        const c = d.physicalCounts.find((x) => x.id === id);
        if (!c || c.status !== 'In Progress') { throw new Error('This count is no longer open.'); }
        Object.entries(counts).forEach(([pid, v]) => {
            if (!c.snapshot.supplies.some((l) => l.productId === pid)) { return; }
            if (v === null || v === '') { delete c.observedSupplies[pid]; return; }
            if (!Number.isInteger(v) || v < 0) { throw new Error('Counted quantities must be whole numbers, 0 or more.'); }
            c.observedSupplies[pid] = v;
        });
    });
}

export async function cancelCount(id) {
    requireCap('inventory.adjust.propose');
    return transact((d) => {
        const c = d.physicalCounts.find((x) => x.id === id);
        if (!c || c.status !== 'In Progress') { throw new Error('Only a count in progress can be cancelled.'); }
        c.status = 'Cancelled'; c.completedAt = new Date().toISOString();
        audit(d, { action: 'Physical count cancelled', module: 'Physical Count', record: c.id });
    });
}

export async function submitCount(id) {
    requireCap('inventory.adjust.propose');
    return transact((d) => {
        const c = d.physicalCounts.find((x) => x.id === id);
        if (!c || c.status !== 'In Progress') { throw new Error('This count has already been submitted.'); }
        const missingCounts = c.snapshot.supplies.filter((l) => c.observedSupplies[l.productId] === undefined);
        if (missingCounts.length) { throw new Error('Enter a counted quantity for every supply line (' + missingCounts.length + ' remaining).'); }
        const props = [];
        const add = (type, ref, detail, extra = {}) => props.push({ id: c.id + '-P' + (props.length + 1), type, ref, detail, status: 'Pending', ...extra });
        const seen = new Map(c.observedAssets.map((o) => [o.tag, o]));
        c.snapshot.assets.filter((tag) => !seen.has(tag)).forEach((tag) => add('Missing asset', tag, 'Expected at this location but not found during the count.', { assetId: tag }));
        c.observedAssets.forEach((o) => {
            const a = d.assets.find((x) => x.id === o.tag);
            if (!c.snapshot.assets.includes(o.tag)) {
                if (a.locationId && a.locationId !== c.locationId) { add('Incorrect location', o.tag, 'Found here but recorded at ' + d.locations.find((l) => l.id === a.locationId).name + '.', { assetId: o.tag }); }
                else { add('Unexpected asset', o.tag, 'Found here but not expected at this location (' + a.status + ').', { assetId: o.tag }); }
            }
            if (o.damaged) { add('Damaged asset', o.tag, 'Marked as damaged by the counter.', { assetId: o.tag }); }
        });
        [...new Set(c.events.filter((e) => e.type === 'Duplicate observation').map((e) => e.tag))].forEach((tag) => {
            add('Duplicate observation', tag, 'Scanned ' + (1 + c.events.filter((e) => e.tag === tag).length) + ' times; counted once. Acknowledge to close.', { assetId: tag });
        });
        c.snapshot.supplies.forEach((l) => {
            const got = c.observedSupplies[l.productId];
            if (got !== l.qty) { const p = d.products.find((x) => x.id === l.productId); add('Quantity mismatch', p.name, 'Expected ' + l.qty + ', counted ' + got + ' (' + (got - l.qty > 0 ? '+' : '') + (got - l.qty) + ' ' + p.unit.toLowerCase() + ').', { productId: l.productId, delta: got - l.qty }); }
        });
        c.proposals = props;
        c.summary = { expectedAssets: c.snapshot.assets.length, observedAssets: c.observedAssets.length, supplyLines: c.snapshot.supplies.length };
        c.status = props.length ? 'In Review' : 'Completed';
        if (!props.length) { c.completedAt = new Date().toISOString(); }
        if (props.length) { pushNotice(d, { toRole: 'admin', type: 'count', category: 'pending', priority: 'normal', eventKey: 'count.approval:' + c.id, referenceType: 'count', referenceId: c.id, text: c.id + ' has ' + props.length + ' adjustment' + (props.length === 1 ? '' : 's') + ' waiting for approval', path: maskedHref('/inventory/count', c.id) }); }
        audit(d, { action: 'Physical count submitted', module: 'Physical Count', record: c.id, after: { discrepancies: props.length } });
        return { discrepancies: props.length };
    });
}

/** Approve or reject one proposal. Only an administrator who did not start the count may decide. */
export async function decideProposal(id, proposalId, approve) {
    const actor = getActor();
    return transact((d) => {
        const c = d.physicalCounts.find((x) => x.id === id);
        const p = c && c.proposals.find((x) => x.id === proposalId);
        if (!c || !p) { throw new Error('Proposal not found.'); }
        requireCap('inventory.adjust.approve', 'Only an administrator can approve or reject adjustments.');
        if (c.startedBy === actor.id) { throw new Error('You started this count, so a different administrator must review its adjustments.'); }
        if (c.status !== 'In Review' || p.status !== 'Pending') { throw new Error('This proposal has already been decided.'); }
        if (approve) {
            const a = p.assetId ? d.assets.find((x) => x.id === p.assetId) : null;
            if (p.type === 'Missing asset') {
                if (!EXPECTED_STATUSES.includes(a.status) || a.locationId !== c.locationId) { throw new Error(a.id + ' changed after the count started. Reject this proposal and recount it.'); }
                audit(d, { action: 'Count adjustment approved', module: 'Physical Count', record: a.id, before: { status: a.status, location: a.locationId }, after: { status: 'Lost', location: null }, reason: p.type + ' · ' + c.id });
                a.status = 'Lost'; a.locationId = null;
            } else if (p.type === 'Unexpected asset' || p.type === 'Incorrect location') {
                audit(d, { action: 'Count adjustment approved', module: 'Physical Count', record: a.id, before: { status: a.status, location: a.locationId }, after: { status: a.status === 'Lost' ? 'On Hold' : a.status, location: c.locationId }, reason: p.type + ' · ' + c.id });
                a.locationId = c.locationId; if (a.status === 'Lost') { a.status = 'On Hold'; }
            } else if (p.type === 'Damaged asset') {
                audit(d, { action: 'Count adjustment approved', module: 'Physical Count', record: a.id, before: { condition: a.condition }, after: { condition: 'Poor' }, reason: p.type + ' · ' + c.id });
                a.condition = 'Poor';
            } else if (p.type === 'Quantity mismatch') {
                let bal = d.supplyBalances.find((b) => b.productId === p.productId && b.locationId === c.locationId);
                if (!bal) { bal = { productId: p.productId, locationId: c.locationId, qty: 0 }; d.supplyBalances.push(bal); }
                const before = bal.qty, after = before + p.delta;
                if (after < 0) { throw new Error('Stock cannot go below zero. Reject this proposal and recount.'); }
                bal.qty = after;
                d.stockMovements.push({ id: 'MOV-' + pad(maxNo(d.stockMovements, 'MOV-') + 1, 6), productId: p.productId, locationId: c.locationId, type: 'Adjustment', qty: p.delta, before, after, date: d.today, reference: c.id, note: 'Physical count adjustment' });
                audit(d, { action: 'Count adjustment approved', module: 'Physical Count', record: p.ref, before: { quantity: before }, after: { quantity: after }, reason: p.type + ' · ' + c.id });
            }
        } else {
            audit(d, { action: 'Count adjustment rejected', module: 'Physical Count', record: p.ref, reason: p.type + ' · ' + c.id });
        }
        p.status = approve ? 'Approved' : 'Rejected'; p.decidedBy = actor.id; p.decidedAt = new Date().toISOString();
        if (!c.proposals.some((x) => x.status === 'Pending')) { c.status = 'Completed'; c.completedAt = new Date().toISOString(); c.approvedBy = actor.id; }
        return c.status;
    });
}
