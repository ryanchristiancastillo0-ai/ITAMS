/*
 * Versioned demo store (localStorage). All writes go through transact(): the mutator runs on a clone,
 * and the result is committed only if it completes AND persists, so related changes succeed or fail together.
 * Replace the services that use this store with fetch() calls when the backend exists.
 */
import { generateSeed } from '../mock/seed.js';

const KEY = 'itams.demo.v1';
const APPEND_ON_UPGRADE = ['assignments'];
const listeners = new Set();
let state = null;
let persistent = true;

function persist(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); persistent = true; return true; } catch (e) { persistent = false; return false; }
}
function load() {
    const fresh = generateSeed();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') { persist(fresh); return fresh; }
    // Never overwrite demo changes: only collections introduced by a newer seed revision are added.
    let added = false;
    Object.keys(fresh).forEach((k) => {
        if (!(k in saved)) { saved[k] = fresh[k]; added = true; return; }
        // Records that predate a newer field get it filled in (by id); existing values are never replaced.
        if (Array.isArray(saved[k]) && Array.isArray(fresh[k]) && fresh[k][0] && fresh[k][0].id) {
            const byId = new Map(fresh[k].map((r) => [r.id, r]));
            saved[k].forEach((rec) => { const f = byId.get(rec.id); if (f) { Object.keys(f).forEach((key) => { if (!(key in rec)) { rec[key] = f[key]; added = true; } }); } });
        }
    });
    // A newer seed revision may add history records to a collection that already exists (e.g. past assignments). They are appended by id.
    if ((saved.revision || 0) < fresh.revision) {
        if (Array.isArray(saved.audit) && !saved.audit.length && fresh.audit) { saved.audit = fresh.audit; } // history added in revision 8
        APPEND_ON_UPGRADE.forEach((k) => {
            const have = new Set((saved[k] || []).map((r) => r.id));
            (fresh[k] || []).forEach((r) => { if (!have.has(r.id)) { saved[k].push(r); added = true; } });
        });
        added = true;
    }
    if (added) { saved.revision = fresh.revision; persist(saved); }
    return saved;
}

let actor = null;
export function setActor(user) { actor = user; }

/** Append an audit entry to a draft state (call inside transact so it commits with the change). */
export function audit(draft, { action, module, record, before = null, after = null, reason = '' }) {
    draft.audit = draft.audit || [];
    draft.audit.push({
        id: 'AUD-' + String(draft.audit.length + 1).padStart(6, '0'), at: new Date().toISOString(), actorId: actor ? actor.id : null,
        actor: actor ? actor.name : 'System', role: actor ? actor.role : '', action, module, record, before, after, reason,
    });
}

export function getState() { if (!state) { state = load(); } return state; }
export function isPersistent() { getState(); return persistent; }
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() { listeners.forEach((fn) => { try { fn(state); } catch (e) { /* a listener must not break a commit */ } }); }

/** Run a mutator against a draft copy. Throwing (or failing to persist) leaves the previous state intact. */
export async function transact(mutator) {
    const draft = structuredClone(getState());
    const result = await mutator(draft);
    if (!persist(draft)) { throw new Error('Changes could not be saved in this browser.'); }
    state = draft; notify();
    return result;
}

/**
 * Reference data (departments, locations, employees, catalog) now lives in the database. Pages that have not moved to their own
 * API yet still read these lists from this store, so each page load replaces them with the database copy.
 */
const REFERENCE_KEYS = ['departments', 'locations', 'employees', 'categories', 'suppliers', 'products'];
export function applyReference(data) {
    const next = structuredClone(getState());
    REFERENCE_KEYS.forEach((k) => { if (Array.isArray(data[k])) { next[k] = data[k]; } });
    persist(next); state = next; notify();
}

/** Re-read the saved data (another tab changed it). */
export function reload() { state = null; getState(); notify(); }

export function resetDemo() {
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    state = null; getState(); notify();
}

/** The current demo identity (set once per page load from the server-rendered context). */
export function getActor() { return actor; }
