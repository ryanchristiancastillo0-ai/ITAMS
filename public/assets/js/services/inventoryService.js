/* Inventory reads. Async so pages keep working unchanged when these become fetch() calls. */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { requireCap } from './access.js';
import { resolveRecord, maskedHref } from '../core/idMask.js';

/** Individually tracked assets joined with product, category, department, location and active holder. */
export async function listAssets() {
    const s = getState();
    const by = (arr) => new Map(arr.map((x) => [x.id, x]));
    const products = by(s.products), cats = by(s.categories), deps = by(s.departments), locs = by(s.locations), emps = by(s.employees);
    const active = new Map(s.assignments.filter((a) => a.status === 'active').map((a) => [a.assetId, a]));
    return s.assets.map((a) => {
        const p = products.get(a.productId), asg = active.get(a.id);
        let holder = '', holderKind = '';
        if (asg) {
            holderKind = asg.holderType;
            holder = asg.holderType === 'employee' ? emps.get(asg.holderId).name : deps.get(asg.holderId).name;
        }
        return {
            id: a.id, tag: a.id, productId: a.productId, imageUrl: p.imageUrl, name: p.name, brand: p.brand, category: cats.get(p.categoryId).name, serial: a.serial,
            department: deps.get(a.departmentId).name, holder, holderKind, location: a.locationId ? locs.get(a.locationId).name : 'Unknown',
            condition: a.condition, status: a.status, archived: Boolean(a.archivedAt), archivedAt: a.archivedAt || '', archivedBy: a.archivedBy || '',
            purchaseDate: a.purchaseDate, warrantyEnd: a.warrantyEnd,
        };
    });
}

export async function assetFacets() {
    const s = getState();
    return {
        categories: s.categories.filter((c) => c.tracking === 'individual').map((c) => c.name),
        departments: s.departments.map((d) => d.name),
        locations: s.locations.filter((l) => l.type !== 'Site').map((l) => l.name).concat('Unknown'),
        statuses: ['Available', 'Assigned', 'On Hold', 'Under Repair', 'Lost', 'Retired', 'Archived'],
        conditions: ['New', 'Good', 'Fair', 'Poor'],
    };
}

/** One row per product model: individual products count units by status, supplies count quantity. Units are never mixed. */
export async function listInventory() {
    const s = getState();
    const cats = new Map(s.categories.map((c) => [c.id, c.name]));
    const locs = new Map(s.locations.map((l) => [l.id, l.name]));
    const deps = new Map(s.departments.map((d) => [d.id, d.name]));
    return s.products.map((p) => {
        const base = { id: p.id, name: p.name, brand: p.brand, category: cats.get(p.categoryId), unit: p.unit, active: p.active, imageUrl: p.imageUrl };
        if (p.tracking === 'individual') {
            const units = s.assets.filter((a) => a.productId === p.id && !a.archivedAt);
            const available = units.filter((a) => a.status === 'Available').length;
            return {
                ...base, tracking: 'Individual', available, assigned: units.filter((a) => a.status === 'Assigned').length, total: units.length,
                status: available > 0 ? 'In Stock' : 'Out of Stock', departments: [...new Set(units.map((a) => deps.get(a.departmentId)))],
                locations: [...new Set(units.map((a) => (a.locationId ? locs.get(a.locationId) : 'Unknown')))], href: '/inventory/assets?q=' + encodeURIComponent(p.name),
            };
        }
        const bal = s.supplyBalances.filter((b) => b.productId === p.id);
        const qty = bal.reduce((n, b) => n + b.qty, 0), min = p.minStock || 0;
        return {
            ...base, tracking: 'Quantity', available: qty, assigned: null, total: qty, status: qty <= 0 ? 'Out of Stock' : qty < min ? 'Low Stock' : 'In Stock',
            departments: [], locations: bal.filter((b) => b.qty > 0).map((b) => locs.get(b.locationId)), href: maskedHref('/inventory/supplies', p.id),
        };
    });
}

const ASSET_CONDITIONS = ['New', 'Good', 'Fair', 'Poor'];
const serialKey = (v) => String(v || '').toUpperCase().replace(/[\s\-_.]/g, '');

/** Update editable inventory fields of an asset (serial, condition, department, location). Availability status stays workflow-controlled. */
export async function updateAsset(id, values) {
    requireCap('inventory.edit');
    const s = getState();
    const current = s.assets.find((x) => x.id === id);
    if (!current) { throw new Error('Asset not found.'); }
    if (current.archivedAt) { throw new Error('Restore this archived asset before editing it.'); }
    const serial = String(values.serial ?? '').trim();
    if (serial.length > 100) { throw new FormError({ serial: 'Serial number must be 100 characters or fewer.' }); }
    if (serial) {
        const key = serialKey(serial);
        if (s.assets.some((x) => x.id !== id && x.serial && serialKey(x.serial) === key)) {
            throw new FormError({ serial: 'Another asset already uses this serial number.' });
        }
    }
    const condition = String(values.condition ?? '');
    if (!ASSET_CONDITIONS.includes(condition)) { throw new FormError({ condition: 'Choose a condition.' }); }
    const dept = s.departments.find((d) => d.name === values.department);
    if (!dept) { throw new FormError({ department: 'Choose a department.' }); }
    let locationId = null;
    if (values.location && values.location !== 'Unknown') {
        const loc = s.locations.find((l) => l.name === values.location);
        if (!loc) { throw new FormError({ location: 'Choose a location.' }); }
        locationId = loc.id;
    }
    return transact((d) => {
        const a = d.assets.find((x) => x.id === id);
        const before = { serial: a.serial, condition: a.condition, department: a.departmentId, location: a.locationId || null };
        a.serial = serial;
        a.condition = condition;
        a.departmentId = dept.id;
        a.locationId = locationId;
        audit(d, { action: 'Asset information updated', module: 'Inventory', record: a.id + ' · ' + a.serial, before, after: { serial, condition, department: dept.id, location: locationId } });
        return a.id;
    });
}

/** Soft archive/restore an asset. Records are never deleted; archived assets stay visible and are excluded from new custody flows. */
export async function archiveAsset(id, archived = true) {
    requireCap('inventory.archive');
    const s = getState();
    const a = s.assets.find((x) => x.id === id);
    if (!a) { throw new Error('Asset not found.'); }
    if (archived) {
        if (a.archivedAt) { return id; }
        if (s.assignments.some((x) => x.assetId === id && x.status === 'active')) { throw new Error('Return or transfer this asset before archiving it.'); }
        if (a.status === 'Under Repair') { throw new Error('Complete or cancel the repair before archiving this asset.'); }
    } else if (!a.archivedAt) { return id; }
    return transact((d) => {
        const x = d.assets.find((y) => y.id === id);
        const actor = getActor();
        if (archived) { x.archivedAt = d.today; x.archivedBy = actor ? actor.name : 'System'; }
        else { delete x.archivedAt; delete x.archivedBy; }
        audit(d, { action: archived ? 'Asset archived' : 'Asset restored', module: 'Inventory', record: x.id, after: { archived: archived } });
        return x.id;
    });
}

export async function inventoryFacets() {
    const s = getState();
    return {
        categories: s.categories.map((c) => c.name), departments: s.departments.map((d) => d.name),
        locations: s.locations.filter((l) => l.type !== 'Site').map((l) => l.name).concat('Unknown'),
    };
}

/** One asset with its product, supplier, active custody, assignment history and dated events. Null if unknown. */
export async function getAssetDetail(tag) {
    const s = getState();
    const a = resolveRecord(s.assets, tag);
    if (!a) { return null; }
    const find = (arr, id) => arr.find((x) => x.id === id);
    const p = find(s.products, a.productId);
    const holderName = (x) => ((x.holderType === 'employee' ? find(s.employees, x.holderId) : find(s.departments, x.holderId)) || {}).name || 'Unknown';
    const assignments = s.assignments.filter((x) => x.assetId === a.id)
        .map((x) => ({ ...x, holder: holderName(x), contact: x.contactId ? find(s.employees, x.contactId).name : '' }))
        .sort((m, n) => n.startDate.localeCompare(m.startDate));
    const events = [{ date: a.purchaseDate, title: 'Registered in inventory', detail: 'Received from ' + find(s.suppliers, a.supplierId).name + '. Condition: ' + a.condition + '.' }];
    assignments.forEach((x) => {
        const who = x.holder + (x.holderType === 'department' ? ' (shared department)' : '');
        events.push({ date: x.startDate, title: 'Assigned to ' + who, detail: (x.kind === 'loan' ? 'Temporary loan' : 'Permanent assignment') + ' · ' + x.id });
        if (x.endDate) { events.push({ date: x.endDate, title: a.status === 'Lost' ? 'Reported lost while held by ' + who : 'Returned by ' + who, detail: x.id + ' closed' }); }
    });
    events.sort((m, n) => n.date.localeCompare(m.date));
    return {
        asset: a, product: p, category: find(s.categories, p.categoryId).name, supplier: find(s.suppliers, a.supplierId).name,
        department: find(s.departments, a.departmentId).name, location: a.locationId ? find(s.locations, a.locationId).name : 'Unknown',
        active: assignments.find((x) => x.status === 'active') || null, assignments, events, today: s.today,
    };
}
