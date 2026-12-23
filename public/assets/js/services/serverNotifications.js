/*
 * Server-backed notifications (/api/notifications): the notifications table is the source of truth.
 * Keeps a cached list + change cursor, refreshes immediately when a Web Push arrives, on focus/visibility/online,
 * and with a light adaptive timer (20s visible / 60s hidden, exponential backoff on errors). No polling inside the SW.
 */
import { api } from './api.js';
import { handleServerNotificationSync, initNotificationSound } from '../core/notification-sound.js';

const VISIBLE_MS = 20000;
const HIDDEN_MS = 60000;
const MAX_BACKOFF_MS = 300000;

const state = {
    items: [],
    unread: 0,
    cursor: 0,
    loaded: false,
    loading: null,
    listeners: new Set(),
    started: false,
    timer: 0,
    failures: 0,
    lastRefresh: 0,
};

export function subscribeServerNotifications(fn) {
    state.listeners.add(fn);
    return () => state.listeners.delete(fn);
}

export function serverNotificationsState() {
    return state;
}

function emit() {
    for (const fn of [...state.listeners]) {
        try { fn(); } catch (e) { console.error(e); }
    }
}

function apply(data, replace) {
    if (replace) {
        state.items = Array.isArray(data.items) ? data.items.slice() : [];
    } else if (Array.isArray(data.items)) {
        const map = new Map(state.items.map((n) => [n.id, n]));
        for (const item of data.items) { if (item && item.id) { map.set(item.id, item); } }
        state.items = [...map.values()];
    }
    if (typeof data.unread === 'number') { state.unread = Math.max(0, data.unread); }
    if (typeof data.cursor === 'number') { state.cursor = data.cursor; }
    state.items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(b.id || '').localeCompare(String(a.id || '')));
    state.loaded = true;
    state.failures = 0;
    state.lastRefresh = Date.now();
}

async function fetchFull(baseline = false) {
    const data = await api.get('/notifications?pageSize=50');
    apply(data, true);
    handleServerNotificationSync({ items: state.items, unread: state.unread, reset: true }, { baseline });
    emit();
    return data;
}

export function loadServerNotifications() {
    if (state.loaded) { return Promise.resolve(); }
    if (state.loading) { return state.loading; }
    state.loading = fetchFull(true)
        .catch((err) => { state.failures++; throw err; })
        .finally(() => { state.loading = null; });
    return state.loading;
}

export function refreshServerNotifications() {
    if (state.loading) { return state.loading; }
    state.loading = (async () => {
        if (!state.loaded) { return fetchFull(true); }
        const data = await api.get('/notifications/updates?cursor=' + encodeURIComponent(state.cursor));
        if (data && data.reset) { return fetchFull(true); }
        apply(data || {}, false);
        handleServerNotificationSync({ items: Array.isArray(data && data.items) ? data.items : [], unread: state.unread, reset: false }, { baseline: false });
        emit();
        return data;
    })()
        .catch((err) => { state.failures++; throw err; })
        .finally(() => { state.loading = null; state.lastRefresh = Date.now(); });
    return state.loading;
}

function applyOptimistic(ids, unread) {
    const set = new Set(ids);
    state.items = state.items.map((n) => (set.has(n.id) ? { ...n, unread } : n));
    emit();
}

export async function markServerRead(ids) {
    const list = ids.filter(Boolean);
    if (!list.length) { return; }
    const res = await api.post('/notifications/read', { ids: list });
    if (res && typeof res.unread === 'number') { state.unread = res.unread; }
    if (res && typeof res.cursor === 'number') { state.cursor = res.cursor; }
    applyOptimistic(list, false);
}

export async function markServerUnread(ids) {
    const list = ids.filter(Boolean);
    if (!list.length) { return; }
    const res = await api.post('/notifications/unread', { ids: list });
    if (res && typeof res.unread === 'number') { state.unread = res.unread; }
    if (res && typeof res.cursor === 'number') { state.cursor = res.cursor; }
    applyOptimistic(list, true);
}

export async function markAllServerRead() {
    const res = await api.post('/notifications/read-all');
    if (res && typeof res.unread === 'number') { state.unread = res.unread; }
    if (res && typeof res.cursor === 'number') { state.cursor = res.cursor; }
    state.items = state.items.map((n) => ({ ...n, unread: false }));
    emit();
}

function scheduleNext() {
    clearTimeout(state.timer);
    const base = document.hidden ? HIDDEN_MS : VISIBLE_MS;
    const delay = Math.min(MAX_BACKOFF_MS, base * Math.pow(2, Math.min(3, state.failures)));
    state.timer = setTimeout(async () => {
        try { await refreshServerNotifications(); } catch (e) { /* 401 handled by api.js */ }
        scheduleNext();
    }, delay);
}

/** Start server notification sync once per page (called from initShell). */
export function startServerNotificationSync() {
    if (state.started || typeof window === 'undefined') { return; }
    state.started = true;
    loadServerNotifications().catch(() => {});
    window.addEventListener('itams:push', () => { refreshServerNotifications().catch(() => {}); });
    window.addEventListener('online', () => { refreshServerNotifications().catch(() => {}); });
    window.addEventListener('focus', () => {
        if (Date.now() - state.lastRefresh > 5000) { refreshServerNotifications().catch(() => {}); }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - state.lastRefresh > 5000) {
            refreshServerNotifications().catch(() => {});
        }
        scheduleNext();
    });
    scheduleNext();
}
