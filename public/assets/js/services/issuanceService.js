/*
 * Supply issuance: consumables leaving stock for a department. A request is Pending until it is issued;
 * issuing takes the stock from the locations holding the most, writes the stock movements and updates the
 * balances in one atomic commit, so a balance can never go negative.
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { stockStatus } from './supplyService.js';
import { nextRef, maxNo, pad, holderName, event } from './txCommon.js';
import { requireCap } from './access.js';
import { resolveRecord } from '../core/idMask.js';

export const STATUSES = ['Pending', 'Completed', 'Cancelled'];
const onHand = (s, productId) => s.supplyBalances.filter((b) => b.productId === productId).reduce((n, b) => n + b.qty, 0);

function join(s, i) {
    const prod = new Map(s.products.map((p) => [p.id, p]));
    const units = i.lines.reduce((n, l) => n + l.qty, 0);
    const short = i.status === 'Pending' ? i.lines.filter((l) => onHand(s, l.productId) < l.qty) : [];
    const first = prod.get(i.lines[0].productId);
    return {
        id: i.id, department: (s.departments.find((d) => d.id === i.departmentId) || {}).name || '—', recipient: holderName(s, 'employee', i.recipientId), purpose: i.purpose,
        items: i.lines.length, units, summary: first.name + (i.lines.length > 1 ? ' +' + (i.lines.length - 1) + ' more' : ''), requestedAt: i.requestedAt, issuedAt: i.issuedAt || '',
        issuedBy: i.issuedBy ? holderName(s, 'employee', i.issuedBy) : '', status: i.status, open: i.status === 'Pending', short: short.map((l) => prod.get(l.productId).name),
        stockState: i.status !== 'Pending' ? '' : short.length ? 'Waiting for Stock' : 'Ready',
        value: i.lines.reduce((n, l) => n + l.qty * prod.get(l.productId).unitCost, 0),
    };
}

export async function listIssuances() {
    const s = getState();
    return s.issuances.map((i) => join(s, i));
}
export async function issuanceFacets() {
    const s = getState();
    return { departments: s.departments.map((d) => d.name), statuses: STATUSES, stock: ['Ready', 'Waiting for Stock'] };
}
export async function issuanceSummary() {
    const s = getState();
    const rows = s.issuances.map((i) => join(s, i));
    const open = rows.filter((r) => r.open);
    return {
        pending: open.length, waiting: open.filter((r) => r.stockState === 'Waiting for Stock').length, ready: open.filter((r) => r.stockState === 'Ready').length,
        issued30: rows.filter((r) => r.status === 'Completed' && r.issuedAt && (new Date(s.today) - new Date(r.issuedAt)) / 86400000 <= 30).length,
    };
}

export async function issuanceFormData() {
    const s = getState();
    return {
        today: s.today,
        products: s.products.filter((p) => p.tracking === 'quantity' && p.active).map((p) => ({ id: p.id, name: p.name, unit: p.unit, onHand: onHand(s, p.id), min: p.minStock || 0 })),
        departments: s.departments.filter((d) => d.active).map((d) => ({ id: d.id, name: d.name })),
        employees: s.employees.filter((e) => e.status === 'active').map((e) => ({ id: e.id, name: e.name, departmentId: e.departmentId })),
    };
}

export async function getIssuance(id) {
    const s = getState();
    const i = resolveRecord(s.issuances, id);
    if (!i) { return null; }
    const loc = (lid) => (s.locations.find((l) => l.id === lid) || {}).name || '—';
    return {
        row: join(s, i), issuance: i, requestedBy: holderName(s, 'employee', i.requestedBy),
        lines: i.lines.map((l) => {
            const p = s.products.find((x) => x.id === l.productId), have = onHand(s, p.id);
            return { ...l, product: p, onHand: have, enough: have >= l.qty, status: stockStatus(have, p.minStock || 0), allocations: l.allocations.map((a) => ({ ...a, location: loc(a.locationId) })) };
        }),
        today: s.today,
    };
}

function checkLines(d, v) {
    if (!d.departments.some((x) => x.id === v.departmentId && x.active)) { throw new FormError({ departmentId: 'Choose a department.' }); }
    if (!d.employees.some((x) => x.id === v.recipientId && x.status === 'active')) { throw new FormError({ recipientId: 'Choose the person receiving the supplies.' }); }
    if (!String(v.purpose || '').trim()) { throw new FormError({ purpose: 'Say what the supplies are for.' }); }
    if (!v.lines.length) { throw new FormError({}, 'Add at least one supply item.'); }
    const seen = new Set();
    v.lines.forEach((l, n) => {
        const p = d.products.find((x) => x.id === l.productId && x.tracking === 'quantity' && x.active);
        if (!p) { throw new FormError({}, 'Item ' + (n + 1) + ': choose a supply.'); }
        if (seen.has(p.id)) { throw new FormError({}, p.name + ' appears twice. Combine the quantities into one row.'); }
        seen.add(p.id);
        if (!Number.isInteger(l.qty) || l.qty < 1) { throw new FormError({}, 'Item ' + (n + 1) + ' (' + p.name + '): enter a whole quantity of at least 1.'); }
    });
}

/** Take `qty` of a product from the locations with the most stock first. Mutates the draft; returns the allocations. */
function allocate(d, productId, qty, reference, date, note) {
    const p = d.products.find((x) => x.id === productId);
    const have = d.supplyBalances.filter((b) => b.productId === productId).reduce((n, b) => n + b.qty, 0);
    if (have < qty) { throw new FormError({}, 'Not enough stock of ' + p.name + ': ' + qty + ' requested, ' + have + ' on hand.'); }
    let left = qty, movNo = maxNo(d.stockMovements, 'MOV-');
    const out = [];
    d.supplyBalances.filter((b) => b.productId === productId && b.qty > 0).sort((a, b) => b.qty - a.qty).forEach((b) => {
        if (left <= 0) { return; }
        const take = Math.min(b.qty, left), before = b.qty;
        b.qty -= take; left -= take;
        const mid = 'MOV-' + pad(++movNo);
        d.stockMovements.push({ id: mid, productId, locationId: b.locationId, type: 'Issued', qty: -take, before, after: b.qty, date, reference, note });
        out.push({ locationId: b.locationId, qty: take, movementId: mid });
    });
    return out;
}

function fulfil(d, i) {
    const dept = d.departments.find((x) => x.id === i.departmentId);
    const actor = getActor();
    i.lines.forEach((l) => { l.allocations = allocate(d, l.productId, l.qty, i.id, d.today, 'Issued to ' + dept.name); });
    i.status = 'Completed'; i.issuedAt = d.today; i.issuedBy = actor ? actor.id : null;
    i.events.push(event(d.today, 'Completed', actor ? actor.name : 'System', 'Issued from stock'));
}

/** Create a request; with `issueNow` the stock is taken immediately. */
export async function createIssuance(v) {
    requireCap('assignments.create');
    return transact((d) => {
        checkLines(d, v);
        const actor = getActor();
        const id = nextRef(d.issuances, 'ISS-');
        const rec = {
            id, departmentId: v.departmentId, recipientId: v.recipientId, requestedBy: actor ? actor.id : v.recipientId, requestedAt: d.today, issuedBy: null, issuedAt: null, purpose: v.purpose.trim(), notes: (v.notes || '').trim(),
            status: 'Pending', lines: v.lines.map((l) => ({ productId: l.productId, qty: l.qty, allocations: [] })), events: [event(d.today, 'Requested', actor ? actor.name : 'System', v.purpose.trim())],
        };
        d.issuances.push(rec);
        if (v.issueNow) { fulfil(d, rec); }
        audit(d, { action: v.issueNow ? 'Supplies issued' : 'Issuance requested', module: 'Supply Issuance', record: id + ' · ' + rec.lines.length + ' item(s)', after: { department: d.departments.find((x) => x.id === v.departmentId).name, status: rec.status } });
        return { id, status: rec.status };
    });
}

/** Issue a pending request now. Fails with a clear message (and changes nothing) if any line lacks stock. */
export async function issuePending(id) {
    requireCap('assignments.create');
    return transact((d) => {
        const i = d.issuances.find((x) => x.id === id);
        if (!i) { throw new Error('Issuance not found.'); }
        if (i.status !== 'Pending') { throw new Error(i.id + ' is already ' + i.status.toLowerCase() + '.'); }
        fulfil(d, i);
        audit(d, { action: 'Supplies issued', module: 'Supply Issuance', record: i.id, after: { status: 'Completed' } });
    });
}

export async function cancelIssuance(id, note) {
    requireCap('assignments.create');
    return transact((d) => {
        const i = d.issuances.find((x) => x.id === id);
        if (!i) { throw new Error('Issuance not found.'); }
        if (i.status !== 'Pending') { throw new Error(i.id + ' is already ' + i.status.toLowerCase() + '.'); }
        if (!String(note || '').trim()) { throw new FormError({ note: 'Please give a reason.' }); }
        const actor = getActor();
        i.status = 'Cancelled'; i.events.push(event(d.today, 'Cancelled', actor ? actor.name : 'System', note.trim()));
        audit(d, { action: 'Issuance cancelled', module: 'Supply Issuance', record: i.id, after: { reason: note.trim() } });
    });
}
