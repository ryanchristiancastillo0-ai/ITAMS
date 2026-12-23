/* Consumable supplies: balances are per product and storage location; status is always calculated, never edited. */
import { getState, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { requireCap } from './access.js';
import { resolveRecord } from '../core/idMask.js';

export function stockStatus(qty, min) {
    if (qty <= 0) { return 'Out of Stock'; }
    return qty < min ? 'Low Stock' : 'In Stock';
}

/** One row per quantity-tracked product with its total on hand across locations. */
export async function listSupplies() {
    const s = getState();
    const cats = new Map(s.categories.map((c) => [c.id, c.name]));
    const locs = new Map(s.locations.map((l) => [l.id, l.name]));
    return s.products.filter((p) => p.tracking === 'quantity').map((p) => {
        const bal = s.supplyBalances.filter((b) => b.productId === p.id);
        const qty = bal.reduce((n, b) => n + b.qty, 0);
        return {
            id: p.id, name: p.name, brand: p.brand, category: cats.get(p.categoryId), unit: p.unit, qty, min: p.minStock || 0, status: stockStatus(qty, p.minStock || 0),
            locations: bal.filter((b) => b.qty > 0).map((b) => locs.get(b.locationId)), active: p.active, unitCost: p.unitCost,
        };
    });
}

export async function supplyFacets() {
    const s = getState();
    return {
        categories: s.categories.filter((c) => c.tracking === 'quantity').map((c) => c.name),
        statuses: ['In Stock', 'Low Stock', 'Out of Stock'],
        locations: s.locations.filter((l) => l.type === 'Storage area').map((l) => l.name),
    };
}

export async function getSupplyDetail(id) {
    const s = getState();
    const rec = resolveRecord(s.products, id);
    const p = rec && rec.tracking === 'quantity' ? rec : null;
    if (!p) { return null; }
    const rawId = p.id;
    const locs = new Map(s.locations.map((l) => [l.id, l.name]));
    const balances = s.supplyBalances.filter((b) => b.productId === rawId).map((b) => ({ ...b, location: locs.get(b.locationId) })).sort((a, b) => b.qty - a.qty);
    const qty = balances.reduce((n, b) => n + b.qty, 0);
    const movements = s.stockMovements.filter((m) => m.productId === rawId).map((m) => ({ ...m, location: locs.get(m.locationId) }))
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    return {
        product: p, category: s.categories.find((c) => c.id === p.categoryId).name, balances, qty, min: p.minStock || 0, status: stockStatus(qty, p.minStock || 0), movements,
    };
}

/** Every stock movement of quantity-tracked supplies, joined with product and location names. */
export async function listMovements() {
    const s = getState();
    const prods = new Map(s.products.map((p) => [p.id, p]));
    const cats = new Map(s.categories.map((c) => [c.id, c.name]));
    const locs = new Map(s.locations.map((l) => [l.id, l.name]));
    return s.stockMovements.map((m) => {
        const p = prods.get(m.productId);
        return { ...m, product: p.name, unit: p.unit, category: cats.get(p.categoryId), location: locs.get(m.locationId) };
    });
}

/** Minimum stock threshold. The status recalculates automatically from the new value. */
export async function setMinimumStock(id, min) {
    requireCap('products.manage');
    if (!Number.isInteger(min) || min < 0 || min > 100000) { throw new FormError({ min: 'Enter a whole number from 0 to 100,000.' }); }
    return transact((d) => {
        const p = d.products.find((x) => x.id === id && x.tracking === 'quantity');
        if (!p) { throw new Error('Supply not found.'); }
        const before = p.minStock || 0;
        if (before === min) { throw new FormError({ min: 'That is already the current minimum.' }); }
        p.minStock = min;
        audit(d, { action: 'Minimum stock changed', module: 'Consumable Supplies', record: p.id + ' · ' + p.name, before: { minimumStock: before }, after: { minimumStock: min } });
        return { before, after: min };
    });
}
