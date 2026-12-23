/*
 * Equipment and supply requests. Employee submits (Pending) -> IT staff/admin approve (Approved, or Waiting for Stock when nothing
 * is available) or reject with a reason -> staff fulfil by assigning equipment / issuing supplies (Fulfilled).
 * An employee may cancel their own pending request. Nobody can decide their own request.
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { nextRef, event, openLock } from './txCommon.js';
import { requireCap, requireSelf, actorRole } from './access.js';
import { pushNotice } from './notificationService.js';
import { resolveRecord, maskedHref } from '../core/idMask.js';

export const STATUSES = ['Pending', 'Approved', 'Waiting for Stock', 'Fulfilled', 'Rejected', 'Cancelled'];
export const KINDS = ['Equipment', 'Supply'];
const OPEN = ['Pending', 'Approved', 'Waiting for Stock'];

const onHandSupply = (s, productId) => s.supplyBalances.filter((b) => b.productId === productId).reduce((n, b) => n + b.qty, 0);
const freeUnits = (s, productId) => s.assets.filter((a) => a.productId === productId && a.status === 'Available' && !a.archivedAt && !openLock(s, a.id)).length;
/** How many can be supplied right now for a request line. */
export function availableFor(s, productId) {
    const p = s.products.find((x) => x.id === productId);
    return p ? (p.tracking === 'quantity' ? onHandSupply(s, productId) : freeUnits(s, productId)) : 0;
}

function join(s, r, forEmployee = false) {
    const p = s.products.find((x) => x.id === r.productId), cat = s.categories.find((c) => c.id === r.categoryId);
    const e = s.employees.find((x) => x.id === r.requesterId), dept = e && s.departments.find((d) => d.id === e.departmentId);
    const by = r.decidedBy ? (s.employees.find((x) => x.id === r.decidedBy) || {}).name || '' : '';
    return {
        id: r.id, requesterId: r.requesterId, requester: e ? e.name : 'Unknown', department: dept ? dept.name : '—', departmentId: e ? e.departmentId : '', kind: r.kind, product: p ? p.name : '—', productId: r.productId, category: cat ? cat.name : '—',
        qty: r.qty, unit: p ? p.unit : '', neededBy: r.neededBy, createdAt: r.createdAt, status: r.status, open: OPEN.includes(r.status), decidedBy: by, decidedAt: r.decidedAt || '', decisionNote: r.decisionNote || '',
        justification: r.justification, notes: r.notes || '', fulfilment: r.fulfilment, mine: Boolean(getActor() && getActor().id === r.requesterId),
        available: forEmployee ? undefined : availableFor(s, r.productId),
    };
}

/** Staff and admin: every request. */
export async function listRequests() { requireCap('requests.review'); const s = getState(); return s.requests.map((r) => join(s, r)); }
/** Employee: only the signed-in person's own requests. */
export async function listMyRequests() {
    const s = getState(), a = getActor();
    return s.requests.filter((r) => r.requesterId === a.id).map((r) => join(s, r, true)).sort((x, y) => (y.createdAt + y.id).localeCompare(x.createdAt + x.id));
}
export async function requestFacets() { const s = getState(); return { statuses: STATUSES, kinds: KINDS, departments: s.departments.map((d) => d.name) }; }
export async function requestSummary() {
    const s = getState(), rows = s.requests;
    const n = (st) => rows.filter((r) => r.status === st).length;
    return { pending: n('Pending'), approved: n('Approved'), waiting: n('Waiting for Stock'), fulfilled30: rows.filter((r) => r.status === 'Fulfilled' && (new Date(s.today) - new Date((r.fulfilment && r.fulfilment.at) || r.decidedAt || r.createdAt)) / 86400000 <= 30).length, total: rows.length };
}

export async function requestFormData() {
    const s = getState();
    const cats = new Map(s.categories.map((c) => [c.id, c]));
    return {
        today: s.today,
        products: s.products.filter((p) => p.active && cats.get(p.categoryId) && cats.get(p.categoryId).active).map((p) => ({ id: p.id, name: p.name, kind: p.tracking === 'quantity' ? 'Supply' : 'Equipment', category: cats.get(p.categoryId).name, categoryId: p.categoryId, unit: p.unit, inStock: availableFor(s, p.id) > 0 }))
            .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)),
    };
}

export async function getRequest(id) {
    const s = getState(), a = getActor();
    const r = resolveRecord(s.requests, id);
    if (!r) { return null; }
    if (actorRole() === 'employee' && r.requesterId !== a.id) { return null; }
    const row = join(s, r, actorRole() === 'employee');
    const p = s.products.find((x) => x.id === r.productId);
    return {
        row, request: r, product: p, events: r.events,
        fulfilmentHref: r.fulfilment ? (r.fulfilment.type === 'assignment' ? maskedHref('/assignments', r.fulfilment.ref) : maskedHref('/issuance', r.fulfilment.ref)) : '',
        units: p && p.tracking === 'individual' ? s.assets.filter((x) => x.productId === p.id && x.status === 'Available' && !x.archivedAt && !openLock(s, x.id)).map((x) => x.id) : [],
    };
}

export async function createRequest(v) {
    requireCap('requests.create');
    return transact((d) => {
        const actor = getActor();
        const errs = {};
        const p = d.products.find((x) => x.id === v.productId && x.active);
        if (!p) { errs.productId = 'Choose what you need.'; }
        const qty = Number(v.qty);
        if (!Number.isInteger(qty) || qty < 1) { errs.qty = 'Enter a quantity of at least 1.'; }
        else if (p && p.tracking === 'individual' && qty > 5) { errs.qty = 'You can request up to 5 units at a time.'; }
        else if (qty > 200) { errs.qty = 'That quantity is too large. Contact IT.'; }
        if (!v.neededBy) { errs.neededBy = 'Tell us when you need it.'; } else if (v.neededBy < d.today) { errs.neededBy = 'The date cannot be in the past.'; }
        if (String(v.justification || '').trim().length < 10) { errs.justification = 'Give a short business reason (at least 10 characters).'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const id = nextRef(d.requests, 'REQ-');
        d.requests.push({ id, requesterId: actor.id, kind: p.tracking === 'quantity' ? 'Supply' : 'Equipment', categoryId: p.categoryId, productId: p.id, qty, neededBy: v.neededBy, justification: v.justification.trim(), notes: String(v.notes || '').trim(),
            createdAt: d.today, status: 'Pending', decidedBy: null, decidedAt: null, decisionNote: '', fulfilment: null, events: [event(d.today, 'Submitted', actor.name)] });
        audit(d, { action: 'Request submitted', module: 'Requests', record: id + ' · ' + p.name, after: { qty, neededBy: v.neededBy } });
        pushNotice(d, { toRole: 'it_staff', type: 'request', category: 'pending', priority: 'normal', eventKey: 'request.submitted:' + id, referenceType: 'request', referenceId: id, text: id + ' from ' + actor.name + ' is waiting for approval', path: maskedHref('/requests', id) });
        return id;
    });
}

function decide(d, id) {
    const r = d.requests.find((x) => x.id === id);
    if (!r) { throw new Error('Request not found.'); }
    const actor = getActor();
    if (actor && r.requesterId === actor.id) { throw new Error('You cannot decide your own request.'); }
    if (r.status !== 'Pending') { throw new Error(r.id + ' is already ' + r.status.toLowerCase() + '.'); }
    return r;
}

export async function approveRequest(id, note = '') {
    requireCap('requests.approve');
    return transact((d) => {
        const r = decide(d, id), actor = getActor();
        const enough = availableFor(d, r.productId) >= r.qty;
        r.status = enough ? 'Approved' : 'Waiting for Stock'; r.decidedBy = actor.id; r.decidedAt = d.today;
        r.decisionNote = String(note || '').trim() || (enough ? 'Approved.' : 'Approved. Not enough stock right now; waiting for the next delivery.');
        r.events.push(event(d.today, r.status, actor.name, r.decisionNote));
        audit(d, { action: 'Request approved', module: 'Requests', record: r.id, after: { status: r.status } });
        pushNotice(d, { toId: r.requesterId, type: 'request', category: 'success', priority: 'normal', eventKey: 'request.approved:' + r.id, referenceType: 'request', referenceId: r.id, text: r.id + ' was approved' + (enough ? '.' : ', but it is waiting for stock.'), path: maskedHref('/requests', r.id), employeePath: maskedHref('/my-requests', r.id) });
        return r.status;
    });
}

export async function rejectRequest(id, reason) {
    requireCap('requests.approve');
    return transact((d) => {
        const r = decide(d, id), actor = getActor();
        if (!String(reason || '').trim()) { throw new FormError({ note: 'Please give the requester a reason.' }); }
        r.status = 'Rejected'; r.decidedBy = actor.id; r.decidedAt = d.today; r.decisionNote = reason.trim();
        r.events.push(event(d.today, 'Rejected', actor.name, reason.trim()));
        audit(d, { action: 'Request rejected', module: 'Requests', record: r.id, after: { reason: reason.trim() } });
        pushNotice(d, { toId: r.requesterId, type: 'request', category: 'rejection', priority: 'normal', eventKey: 'request.rejected:' + r.id, referenceType: 'request', referenceId: r.id, text: r.id + ' was rejected. Open it to see why.', path: maskedHref('/requests', r.id), employeePath: maskedHref('/my-requests', r.id) });
    });
}

export async function cancelRequest(id) {
    requireCap('requests.cancel.own');
    return transact((d) => {
        const r = d.requests.find((x) => x.id === id), actor = getActor();
        if (!r) { throw new Error('Request not found.'); }
        requireSelf(r.requesterId, 'You can only cancel your own requests.');
        if (r.status !== 'Pending') { throw new Error(r.id + ' is already ' + r.status.toLowerCase() + ' and can no longer be cancelled.'); }
        r.status = 'Cancelled'; r.events.push(event(d.today, 'Cancelled', actor.name, 'Cancelled by requester'));
        audit(d, { action: 'Request cancelled', module: 'Requests', record: r.id });
    });
}

/** After staff assign equipment / issue supplies for a request, link the record and close the request. */
export async function markFulfilled(id, type, ref) {
    requireCap('requests.approve');
    return transact((d) => {
        const r = d.requests.find((x) => x.id === id), actor = getActor();
        if (!r) { throw new Error('Request not found.'); }
        if (!['Approved', 'Waiting for Stock'].includes(r.status)) { throw new Error('Only an approved request can be fulfilled.'); }
        if (type === 'assignment') {
            const a = d.assignments.find((x) => x.id === ref);
            if (!a || a.holderType !== 'employee' || a.holderId !== r.requesterId) { throw new Error('That assignment is not for this requester.'); }
        } else if (type === 'issuance') {
            if (!d.issuances.some((x) => x.id === ref)) { throw new Error('That issuance does not exist.'); }
        } else { throw new Error('Unknown fulfilment type.'); }
        r.status = 'Fulfilled'; r.fulfilment = { type, ref, at: d.today };
        r.events.push(event(d.today, 'Fulfilled', actor.name, (type === 'assignment' ? 'Assigned ' : 'Issued ') + ref));
        audit(d, { action: 'Request fulfilled', module: 'Requests', record: r.id, after: { [type]: ref } });
        pushNotice(d, { toId: r.requesterId, type: 'request', category: 'success', priority: 'normal', eventKey: 'request.fulfilled:' + r.id, referenceType: 'request', referenceId: r.id, text: r.id + ' is fulfilled. ' + (type === 'assignment' ? 'Your equipment is in My Assets.' : 'Your supplies were issued.'), path: maskedHref('/requests', r.id), employeePath: type === 'assignment' ? '/my-assets' : maskedHref('/my-requests', r.id) });
    });
}
