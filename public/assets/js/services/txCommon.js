/* Helpers shared by the transaction services (assignments, issuance, transfers, returns). */
import { getState } from './store.js';

export const OPEN_REPAIR = ['Requested', 'In Progress', 'Awaiting Parts'];
export const pad = (n, w = 6) => String(n).padStart(w, '0');
export const maxNo = (arr, prefix) => arr.reduce((m, r) => Math.max(m, parseInt(String(r.id).slice(prefix.length), 10) || 0), 0);
/** Next reference such as ASN-000074 for a collection (use the draft inside transact so the number is reserved with the change). */
export const nextRef = (arr, prefix) => prefix + pad(maxNo(arr, prefix) + 1);
export const byId = (arr) => new Map(arr.map((x) => [x.id, x]));

export function holderName(s, type, id) {
    const rec = (type === 'department' ? s.departments : s.employees).find((x) => x.id === id);
    return rec ? rec.name : 'Unknown';
}
/** The department a holder belongs to (a shared department is its own department). */
export function holderDepartment(s, type, id) {
    if (type === 'department') { return s.departments.find((d) => d.id === id) || null; }
    const e = s.employees.find((x) => x.id === id);
    return e ? s.departments.find((d) => d.id === e.departmentId) || null : null;
}

/** Why an asset cannot start a new transaction right now ('' = free). One open transfer or return per asset. */
export function openLock(s, assetId, ignoreId = '') {
    const t = (s.transfers || []).find((x) => x.assetId === assetId && x.id !== ignoreId && (x.status === 'Pending' || x.status === 'Approved'));
    if (t) { return 'It already has an open transfer (' + t.id + ').'; }
    const r = (s.returns || []).find((x) => x.assetId === assetId && x.id !== ignoreId && x.status === 'Pending');
    if (r) { return 'It already has an open return (' + r.id + ').'; }
    const rp = (s.repairs || []).find((x) => x.assetId === assetId && x.id !== ignoreId && OPEN_REPAIR.includes(x.status));
    if (rp) { return 'It is being repaired (' + rp.id + ').'; }
    const rt = (s.retirements || []).find((x) => x.assetId === assetId && x.id !== ignoreId && (x.status === 'Proposed' || x.status === 'Approved'));
    if (rt) { return 'It has an open retirement (' + rt.id + ').'; }
    return '';
}

export function assetLabel(s, assetId) {
    const a = s.assets.find((x) => x.id === assetId);
    const p = a && s.products.find((x) => x.id === a.productId);
    return a && p ? a.id + ' · ' + p.name : assetId;
}

export const today = () => getState().today;
export const actorName = (actor) => (actor ? actor.name : 'System');
export const event = (date, status, by, note = '') => ({ date, status, by, note });
