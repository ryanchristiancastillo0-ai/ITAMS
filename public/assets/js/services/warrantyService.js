/* Warranty coverage is derived from each asset's warranty end date; claims are repairs of type "Warranty claim" (see repairService). */
import { getState, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { OPEN_REPAIR, assetLabel } from './txCommon.js';

export const STATES = ['Active', 'Expiring soon', 'Expired'];
const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

export function warrantyState(end, today, window = 30) {
    const left = days(today, end);
    return { daysLeft: left, state: left < 0 ? 'Expired' : left <= window ? 'Expiring soon' : 'Active' };
}

/** Equipment with warranty coverage (retired equipment is excluded). */
export async function listWarranty() {
    const s = getState();
    const sup = new Map(s.suppliers.map((x) => [x.id, x.name]));
    return s.assets.filter((a) => a.status !== 'Retired').map((a) => {
        const p = s.products.find((x) => x.id === a.productId), w = warrantyState(a.warrantyEnd, s.today, (s.settings.org || {}).warrantyAlertDays || 30);
        const claims = s.repairs.filter((r) => r.assetId === a.id && r.type === 'Warranty claim');
        const openClaim = claims.find((r) => OPEN_REPAIR.includes(r.status));
        return {
            tag: a.id, equipment: p.name, category: s.categories.find((c) => c.id === p.categoryId).name, serial: a.serial, supplier: sup.get(a.supplierId) || '—', purchaseDate: a.purchaseDate, warrantyEnd: a.warrantyEnd,
            daysLeft: w.daysLeft, state: w.state, assetStatus: a.status, openClaim: openClaim ? openClaim.id : '', claims: claims.length, extended: Boolean((a.warrantyExtensions || []).length),
            canClaim: w.state !== 'Expired' && ['Available', 'On Hold', 'Assigned'].includes(a.status) && !openClaim,
        };
    });
}

export async function warrantyFacets() {
    const s = getState();
    return { states: STATES, categories: s.categories.filter((c) => c.tracking === 'individual').map((c) => c.name), suppliers: s.suppliers.map((x) => x.name) };
}

export async function warrantySummary() {
    const rows = await listWarranty();
    const s = getState();
    return {
        soon: rows.filter((r) => r.state === 'Expiring soon').length, within90: rows.filter((r) => r.daysLeft >= 0 && r.daysLeft <= 90).length, expired: rows.filter((r) => r.state === 'Expired').length,
        claims: s.repairs.filter((r) => r.type === 'Warranty claim' && OPEN_REPAIR.includes(r.status)).length,
    };
}

/** Warranty claims with their asset and vendor, newest first. */
export async function listClaims() {
    const s = getState();
    const sup = new Map(s.suppliers.map((x) => [x.id, x.name]));
    return s.repairs.filter((r) => r.type === 'Warranty claim').map((r) => {
        const a = s.assets.find((x) => x.id === r.assetId), p = s.products.find((x) => x.id === a.productId);
        return { id: r.id, tag: a.id, equipment: p.name, vendor: sup.get(r.vendorId) || '—', fault: r.fault, openedAt: r.openedAt, status: r.status, finalCost: r.finalCost };
    }).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

export async function warrantyDetail(tag) {
    const s = getState();
    const a = s.assets.find((x) => x.id === tag);
    return a ? { tag: a.id, warrantyEnd: a.warrantyEnd, today: s.today, extensions: a.warrantyExtensions || [] } : null;
}

/** Record a purchased warranty extension (a new, later end date). */
export async function extendWarranty(tag, v) {
    return transact((d) => {
        const a = d.assets.find((x) => x.id === tag);
        if (!a) { throw new Error('Asset not found.'); }
        const errs = {};
        if (!v.newEnd) { errs.newEnd = 'Choose the new warranty end date.'; } else if (v.newEnd <= a.warrantyEnd) { errs.newEnd = 'It must be later than the current end date (' + a.warrantyEnd + ').'; }
        if (!String(v.reference || '').trim()) { errs.reference = 'Enter the extension or contract reference.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const before = a.warrantyEnd;
        a.warrantyExtensions = (a.warrantyExtensions || []).concat({ at: d.today, from: before, to: v.newEnd, reference: v.reference.trim() });
        a.warrantyEnd = v.newEnd;
        audit(d, { action: 'Warranty extended', module: 'Warranty', record: assetLabel(d, a.id), before: { warrantyEnd: before }, after: { warrantyEnd: v.newEnd, reference: v.reference.trim() } });
    });
}
