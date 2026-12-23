/*
 * Receiving and inspection. Validation lives here (shared by the wizard's steps and the final commit), and the commit is atomic:
 * the receipt, the new assets, the stock balances and movements, the audit entry and the draft cleanup succeed together or not at all.
 */
import { getState, transact, audit, getActor } from './store.js';
import { requireCap } from './access.js';
import { resolveRecord } from '../core/idMask.js';

export const REJECT_REASONS = ['Damaged on arrival', 'Defective', 'Wrong model or specification', 'Missing parts or accessories', 'Other'];
export const CONDITIONS = ['New', 'Good', 'Fair'];
export const normalizeSerial = (s) => String(s || '').toUpperCase().replace(/[\s\-_.]/g, '');

const pad = (n, w) => String(n).padStart(w, '0');
const maxNo = (arr, prefix) => arr.reduce((m, r) => Math.max(m, parseInt(String(r.id).slice(prefix.length), 10) || 0), 0);
function addMonths(iso, months) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + months); return d.toISOString().slice(0, 10); }

/** Reference data for the wizard. */
export async function receivingFormData() {
    const s = getState();
    return {
        today: s.today,
        suppliers: s.suppliers.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name })),
        locations: s.locations.filter((l) => l.type === 'Storage area').map((l) => ({ id: l.id, name: l.name })),
        products: s.products.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, tracking: p.tracking, unit: p.unit, unitCost: p.unitCost })),
        employees: s.employees.filter((e) => e.status === 'active').map((e) => ({ id: e.id, name: e.name })),
        departments: s.departments.filter((d) => d.active).map((d) => ({ id: d.id, name: d.name })),
        nextAssetNo: maxNo(s.assets, 'AST-') + 1,
    };
}

/** Business validation per wizard step. Returns a list of plain-language problems (empty = OK). `s` is the state to check against. */
export function validateStep(step, data, s = getState()) {
    const e = [];
    const prod = (id) => s.products.find((p) => p.id === id);
    if (step === 1) {
        if (!data.supplierId || !s.suppliers.some((x) => x.id === data.supplierId && x.active)) { e.push('Choose an active supplier.'); }
        if (!String(data.poRef || '').trim()) { e.push('Purchase order reference is required.'); }
        if (!String(data.deliveryNo || '').trim()) { e.push('Delivery or invoice number is required.'); }
        if (!data.deliveryDate) { e.push('Delivery date is required.'); } else if (data.deliveryDate > s.today) { e.push('Delivery date cannot be in the future.'); }
        if (!s.employees.some((x) => x.id === data.receivedBy && x.status === 'active')) { e.push('Choose the receiving staff member.'); }
        if (!s.locations.some((l) => l.id === data.locationId && l.type === 'Storage area')) { e.push('Choose a receiving location.'); }
        const dup = s.receipts.find((r) => r.supplierId === data.supplierId && String(r.deliveryNo).toLowerCase() === String(data.deliveryNo || '').trim().toLowerCase());
        if (dup) { e.push('Delivery ' + data.deliveryNo.trim() + ' from this supplier was already received (' + dup.id + ').'); }
    }
    if (step === 2) {
        if (!data.lines.length) { e.push('Add at least one delivery item.'); }
        const seen = new Set();
        data.lines.forEach((l, i) => {
            const p = prod(l.productId), n = 'Item ' + (i + 1);
            if (!p) { e.push(n + ': choose a product.'); return; }
            if (!p.active) { e.push(n + ': ' + p.name + ' is inactive.'); }
            if (seen.has(l.productId)) { e.push(n + ': ' + p.name + ' appears twice. Combine the quantities into one row.'); }
            seen.add(l.productId);
            if (!Number.isInteger(l.ordered) || l.ordered < 1) { e.push(n + ': ordered quantity must be a whole number of at least 1.'); }
            if (!Number.isInteger(l.received) || l.received < 0) { e.push(n + ': received quantity must be a whole number, 0 or more.'); }
            else if (Number.isInteger(l.ordered) && l.received > l.ordered) { e.push(n + ': received (' + l.received + ') cannot exceed ordered (' + l.ordered + ').'); }
            if (typeof l.unitCost !== 'number' || !(l.unitCost >= 0)) { e.push(n + ': unit cost must be 0 or more.'); }
        });
        if (data.lines.length && !data.lines.some((l) => l.received > 0)) { e.push('Nothing was received. Enter a received quantity on at least one item.'); }
    }
    if (step === 3) {
        const existing = new Map(s.assets.filter((a) => a.serial).map((a) => [normalizeSerial(a.serial), a.id]));
        const inReceipt = new Map();
        data.lines.filter((l) => l.received > 0).forEach((l) => {
            const p = prod(l.productId), ins = data.inspection[l.key];
            if (!p || !ins) { e.push((p ? p.name : 'An item') + ': inspection is missing.'); return; }
            if (p.tracking === 'individual') {
                if (!ins.units || ins.units.length !== l.received) { e.push(p.name + ': inspection must list all ' + l.received + ' units.'); return; }
                ins.units.forEach((u, i) => {
                    const n = p.name + ' unit ' + (i + 1);
                    if (u.result !== 'Accepted' && u.result !== 'Rejected') { e.push(n + ': choose Accepted or Rejected.'); return; }
                    if (u.result === 'Rejected') { if (!u.reason) { e.push(n + ': a rejection reason is required.'); } return; }
                    const norm = normalizeSerial(u.serial);
                    if (!norm) { if (!String(u.missingReason || '').trim()) { e.push(n + ': enter the serial number, or the reason it is missing.'); } }
                    else if (existing.has(norm)) { e.push(n + ': serial ' + u.serial.trim() + ' already exists (' + existing.get(norm) + ').'); }
                    else if (inReceipt.has(norm)) { e.push(n + ': serial ' + u.serial.trim() + ' is entered twice in this delivery (' + inReceipt.get(norm) + ').'); }
                    else { inReceipt.set(norm, p.name + ' unit ' + (i + 1)); }
                    if (!CONDITIONS.includes(u.condition)) { e.push(n + ': choose the initial condition.'); }
                    if (!s.departments.some((d) => d.id === u.departmentId)) { e.push(n + ': choose the owning department.'); }
                });
            } else {
                const a = ins.accepted, r = ins.rejected;
                if (!Number.isInteger(a) || !Number.isInteger(r) || a < 0 || r < 0) { e.push(p.name + ': accepted and rejected quantities must be whole numbers, 0 or more.'); return; }
                if (a + r !== l.received) { e.push(p.name + ': accepted (' + a + ') + rejected (' + r + ') must equal received (' + l.received + ').'); }
                if (r > 0 && !ins.reason) { e.push(p.name + ': a rejection reason is required.'); }
                if (a > 0 && !s.locations.some((x) => x.id === ins.locationId && x.type === 'Storage area')) { e.push(p.name + ': choose a storage location.'); }
            }
        });
    }
    return e;
}

/** Totals used by the review step and the receipt list. */
export function summarize(data, s = getState()) {
    const lines = data.lines.map((l) => {
        const p = s.products.find((x) => x.id === l.productId);
        const ins = data.inspection[l.key];
        let accepted = 0, rejected = 0;
        if (p && l.received > 0 && ins) {
            if (p.tracking === 'individual') { accepted = (ins.units || []).filter((u) => u.result === 'Accepted').length; rejected = (ins.units || []).filter((u) => u.result === 'Rejected').length; }
            else { accepted = ins.accepted || 0; rejected = ins.rejected || 0; }
        }
        return { key: l.key, product: p, ordered: l.ordered, received: l.received, accepted, rejected, missing: Math.max(0, l.ordered - l.received), unitCost: l.unitCost, value: accepted * l.unitCost };
    });
    const sum = (k) => lines.reduce((n, l) => n + (l[k] || 0), 0);
    return { lines, ordered: sum('ordered'), received: sum('received'), accepted: sum('accepted'), rejected: sum('rejected'), missing: sum('missing'), value: sum('value') };
}

export async function confirmReceipt(data, draftId = null) {
    requireCap('inventory.receive');
    return transact((d) => {
        for (const step of [1, 2, 3]) {
            const errs = validateStep(step, data, d);
            if (errs.length) { const err = new Error(errs[0]); err.problems = errs; err.step = step; throw err; }
        }
        const id = 'RCV-' + pad(maxNo(d.receipts, 'RCV-') + 1, 6);
        let assetNo = maxNo(d.assets, 'AST-'), movNo = maxNo(d.stockMovements, 'MOV-');
        const lines = [];
        data.lines.filter((l) => l.received > 0).forEach((l) => {
            const p = d.products.find((x) => x.id === l.productId), ins = data.inspection[l.key];
            if (p.tracking === 'individual') {
                const units = ins.units.map((u) => {
                    if (u.result === 'Rejected') { return { serial: u.serial.trim(), result: 'Rejected', reason: u.reason }; }
                    const aid = 'AST-' + pad(++assetNo, 6);
                    d.assets.push({
                        id: aid, productId: p.id, serial: u.serial.trim(), serialMissingReason: u.serial.trim() ? '' : u.missingReason.trim(), departmentId: u.departmentId, status: 'Available',
                        purchaseDate: data.deliveryDate, unitCost: l.unitCost, supplierId: data.supplierId, warrantyEnd: addMonths(data.deliveryDate, p.warrantyMonths || 0),
                        locationId: data.locationId, condition: u.condition, receiptId: id,
                    });
                    return { serial: u.serial.trim(), result: 'Accepted', assetId: aid, condition: u.condition, departmentId: u.departmentId, missingReason: u.serial.trim() ? '' : u.missingReason.trim() };
                });
                lines.push({ productId: p.id, tracking: 'individual', ordered: l.ordered, received: l.received, accepted: units.filter((u) => u.result === 'Accepted').length, rejected: units.filter((u) => u.result === 'Rejected').length, rejectReason: '', unitCost: l.unitCost, locationId: data.locationId, units });
            } else {
                if (ins.accepted > 0) {
                    let bal = d.supplyBalances.find((b) => b.productId === p.id && b.locationId === ins.locationId);
                    if (!bal) { bal = { productId: p.id, locationId: ins.locationId, qty: 0 }; d.supplyBalances.push(bal); }
                    const before = bal.qty; bal.qty += ins.accepted;
                    d.stockMovements.push({ id: 'MOV-' + pad(++movNo, 6), productId: p.id, locationId: ins.locationId, type: 'Received', qty: ins.accepted, before, after: bal.qty, date: data.deliveryDate, reference: id, note: 'Delivery ' + data.deliveryNo.trim() + ' received' });
                }
                lines.push({ productId: p.id, tracking: 'quantity', ordered: l.ordered, received: l.received, accepted: ins.accepted, rejected: ins.rejected, rejectReason: ins.reason || '', unitCost: l.unitCost, locationId: ins.accepted > 0 ? ins.locationId : data.locationId });
            }
        });
        d.receipts.push({
            id, supplierId: data.supplierId, poRef: data.poRef.trim(), deliveryNo: data.deliveryNo.trim(), deliveryDate: data.deliveryDate, locationId: data.locationId,
            receivedBy: data.receivedBy, notes: (data.notes || '').trim(), status: 'Completed', createdAt: new Date().toISOString(), lines,
        });
        const acc = lines.reduce((n, l) => n + l.accepted, 0), rej = lines.reduce((n, l) => n + l.rejected, 0);
        audit(d, { action: 'Delivery received', module: 'Receiving', record: id + ' · ' + data.deliveryNo.trim(), after: { accepted: acc, rejected: rej, items: lines.length } });
        if (draftId) { d.receiptDrafts = d.receiptDrafts.filter((x) => x.id !== draftId); }
        return id;
    });
}

// ---------------- Receipts ----------------
export async function listReceipts() {
    const s = getState();
    const sup = new Map(s.suppliers.map((x) => [x.id, x.name])), loc = new Map(s.locations.map((x) => [x.id, x.name])), emp = new Map(s.employees.map((x) => [x.id, x.name]));
    return s.receipts.map((r) => {
        const sum = (k) => r.lines.reduce((n, l) => n + l[k], 0);
        const ordered = sum('ordered'), received = sum('received'), accepted = sum('accepted'), rejected = sum('rejected');
        return {
            id: r.id, date: r.deliveryDate, supplier: sup.get(r.supplierId), poRef: r.poRef, deliveryNo: r.deliveryNo, location: loc.get(r.locationId), receivedBy: emp.get(r.receivedBy),
            items: r.lines.length, ordered, received, accepted, rejected, missing: Math.max(0, ordered - received), value: r.lines.reduce((n, l) => n + l.accepted * l.unitCost, 0),
            issues: rejected > 0 || ordered > received ? 'Has issues' : 'Complete',
            archived: Boolean(r.archivedAt), archivedAt: r.archivedAt || '', archivedBy: r.archivedBy || '',
        };
    });
}

/** Soft archive/restore a completed receipt. Posted stock and generated assets are never changed or deleted. */
export async function archiveReceipt(id, archived = true) {
    requireCap('inventory.archive');
    const s = getState();
    const r = s.receipts.find((x) => x.id === id);
    if (!r) { throw new Error('Receipt not found.'); }
    if (archived ? r.archivedAt : !r.archivedAt) { return id; }
    return transact((d) => {
        const x = d.receipts.find((y) => y.id === id);
        const actor = getActor();
        if (archived) { x.archivedAt = d.today; x.archivedBy = actor ? actor.name : 'System'; }
        else { delete x.archivedAt; delete x.archivedBy; }
        audit(d, { action: archived ? 'Receipt archived' : 'Receipt restored', module: 'Receiving', record: x.id, after: { archived } });
        return x.id;
    });
}

export async function receiptFacets() {
    const s = getState();
    return { suppliers: s.suppliers.map((x) => x.name), locations: s.locations.filter((l) => l.type === 'Storage area').map((l) => l.name) };
}

export async function getReceipt(id) {
    const s = getState();
    const r = resolveRecord(s.receipts, id);
    if (!r) { return null; }
    const find = (arr, k) => arr.find((x) => x.id === k);
    return {
        receipt: r, supplier: find(s.suppliers, r.supplierId), location: find(s.locations, r.locationId).name, receivedBy: (find(s.employees, r.receivedBy) || {}).name || 'Unknown',
        lines: r.lines.map((l) => ({ ...l, product: find(s.products, l.productId), locationName: (find(s.locations, l.locationId) || {}).name || '—', units: (l.units || []).map((u) => ({ ...u, department: u.departmentId ? find(s.departments, u.departmentId).name : '' })) })),
    };
}

// ---------------- Drafts ----------------
export async function listDrafts() {
    const s = getState();
    const sup = new Map(s.suppliers.map((x) => [x.id, x.name]));
    return s.receiptDrafts.map((d) => ({ id: d.id, supplier: sup.get(d.data.supplierId) || 'No supplier yet', deliveryNo: d.data.deliveryNo || '—', items: d.data.lines.filter((l) => l.productId).length, step: d.step, updatedAt: d.updatedAt, savedBy: d.savedBy }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export async function getDraft(id) { return resolveRecord(getState().receiptDrafts, id); }

export async function saveDraft(data, step, draftId, savedBy) {
    requireCap('inventory.receive');
    return transact((d) => {
        const now = new Date().toISOString();
        const existing = draftId ? d.receiptDrafts.find((x) => x.id === draftId) : null;
        if (existing) { Object.assign(existing, { data: structuredClone(data), step, updatedAt: now }); return existing.id; }
        const rec = { id: 'DRF-' + pad(maxNo(d.receiptDrafts, 'DRF-') + 1, 6), data: structuredClone(data), step, updatedAt: now, savedBy };
        d.receiptDrafts.push(rec);
        return rec.id;
    });
}

export async function deleteDraft(id) {
    requireCap('inventory.receive');
    return transact((d) => { d.receiptDrafts = d.receiptDrafts.filter((x) => x.id !== id); });
}
