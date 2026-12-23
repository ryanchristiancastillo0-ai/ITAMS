/*
 * Notification sound for real server notifications.
 * - Plays at most once per new notification (or once per batch) per user per browser profile.
 * - Baseline on initial load/reset: no sound for existing notifications.
 * - Persists handled IDs in localStorage (user-scoped, bounded). No sensitive content stored.
 * - Cross-tab claim via Web Locks API when available, with localStorage lock fallback.
 * - Respects server "sound" preference and local per-user volume.
 */
import { getActor } from '../services/store.js';
import { api } from '../services/api.js';

const SOUND_URL = '/assets/sounds/notification.wav';
const DEFAULT_VOLUME = 0.4;
const MAX_HANDLED = 500;
const LOCK_MS = 4000;
const CHANNEL_NAME = 'itams-notification-sound';

const state = {
    ready: false,
    started: false,
    userId: '',
    enabled: false, // server preference
    enabledTouched: false, // true after explicit set (settings) to avoid async pref race
    volume: DEFAULT_VOLUME,
    audio: null,
    unlocked: false,
    seen: new Set(),       // ids seen during this page lifetime
    handled: new Set(),    // ids already sound-handled (persisted)
    baselineDone: false,
    channel: null,
    prefsLoaded: false,
};

function key(suffix) {
    const uid = state.userId || 'anon';
    return `itams:notifSound:v1:${uid}:${suffix}`;
}

function clampVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) { return DEFAULT_VOLUME; }
    return Math.min(1, Math.max(0, n));
}

function loadLocal() {
    try {
        const raw = localStorage.getItem(key('handled'));
        const arr = raw ? JSON.parse(raw) : [];
        state.handled = new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string').slice(-MAX_HANDLED) : []);
    } catch (e) { state.handled = new Set(); }
    try {
        const v = localStorage.getItem(key('volume'));
        if (v !== null) { state.volume = clampVolume(v); }
    } catch (e) { state.volume = DEFAULT_VOLUME; }
}

function persistHandled() {
    try {
        const arr = [...state.handled].slice(-MAX_HANDLED);
        state.handled = new Set(arr);
        localStorage.setItem(key('handled'), JSON.stringify(arr));
    } catch (e) { /* storage unavailable */ }
}

function markHandled(ids) {
    let changed = false;
    for (const id of ids) {
        if (typeof id === 'string' && id && !state.handled.has(id)) {
            state.handled.add(id);
            changed = true;
        }
    }
    if (changed) { persistHandled(); }
}

function isHandled(id) { return state.handled.has(id); }

function getAudio() {
    if (state.audio) { return state.audio; }
    try {
        const a = new Audio(SOUND_URL);
        a.preload = 'auto';
        a.volume = state.volume;
        state.audio = a;
        return a;
    } catch (e) { return null; }
}

function syncVolume() {
    if (state.audio) { state.audio.volume = clampVolume(state.volume); }
}

async function loadPrefs() {
    try {
        const prefs = await api.get('/notifications/preferences');
        if (!state.enabledTouched) {
            state.enabled = Boolean(prefs && prefs.sound);
        }
    } catch (e) { /* keep last known/default */ }
    state.prefsLoaded = true;
}

function currentUserId() {
    const a = getActor();
    return a && a.id ? String(a.id) : '';
}

function ensureUser() {
    const uid = currentUserId();
    if (!uid) { return false; }
    if (state.userId !== uid) {
        // user changed (logout/login different account) -> reset in-memory state
        state.userId = uid;
        state.seen = new Set();
        state.baselineDone = false;
        state.prefsLoaded = false;
        loadLocal();
        loadPrefs().catch(() => {});
    }
    return true;
}

function unlockOnGesture() {
    if (state.unlocked) { return; }
    const unlock = async () => {
        if (state.unlocked) { return; }
        const a = getAudio();
        if (!a) { return; }
        try {
            const prevMuted = a.muted;
            a.muted = true;
            a.volume = clampVolume(state.volume);
            await a.play();
            a.pause();
            a.currentTime = 0;
            a.muted = prevMuted;
            state.unlocked = true;
            cleanup();
        } catch (e) {
            // still blocked; keep listeners for next gesture
        }
    };
    const cleanup = () => {
        document.removeEventListener('pointerdown', unlock, true);
        document.removeEventListener('keydown', unlock, true);
        document.removeEventListener('touchstart', unlock, true);
    };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    document.addEventListener('touchstart', unlock, true);
}

function setupChannel() {
    if (state.channel || typeof BroadcastChannel === 'undefined') { return; }
    try {
        state.channel = new BroadcastChannel(CHANNEL_NAME);
        state.channel.addEventListener('message', (event) => {
            const data = event && event.data;
            if (!data || data.type !== 'handled' || data.userId !== state.userId) { return; }
            const ids = Array.isArray(data.ids) ? data.ids : [];
            markHandled(ids);
            ids.forEach((id) => state.seen.add(id));
        });
    } catch (e) { state.channel = null; }
}

function broadcastHandled(ids) {
    if (!state.channel) { return; }
    try { state.channel.postMessage({ type: 'handled', userId: state.userId, ids }); } catch (e) { /* ignore */ }
}

function storageLockName(batchKey) {
    return key('lock:' + batchKey);
}

function tryLocalLock(batchKey) {
    const name = storageLockName(batchKey);
    const now = Date.now();
    try {
        const raw = localStorage.getItem(name);
        const prev = raw ? JSON.parse(raw) : null;
        if (prev && prev.until && prev.until > now && prev.owner !== tabId()) {
            return false;
        }
        const claim = { owner: tabId(), until: now + LOCK_MS };
        localStorage.setItem(name, JSON.stringify(claim));
        const check = JSON.parse(localStorage.getItem(name) || 'null');
        return Boolean(check && check.owner === claim.owner && check.until === claim.until);
    } catch (e) {
        return true; // if storage lock fails, allow playback attempt (better than never playing)
    }
}

let _tabId = '';
function tabId() {
    if (_tabId) { return _tabId; }
    try {
        _tabId = sessionStorage.getItem('itams:tabId') || '';
    } catch (e) { _tabId = ''; }
    if (!_tabId) {
        _tabId = Math.random().toString(36).slice(2) + Date.now().toString(36);
        try { sessionStorage.setItem('itams:tabId', _tabId); } catch (e) { /* ignore */ }
    }
    return _tabId;
}

async function withPlaybackClaim(batchKey, fn) {
    // Atomic-ish claim: prefer Web Locks, fallback to localStorage lock.
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
        let ran = false;
        try {
            await navigator.locks.request(key('play:' + batchKey), { ifAvailable: true, mode: 'exclusive' }, async (lock) => {
                if (!lock) { return; }
                ran = true;
                await fn();
            });
            return ran;
        } catch (e) {
            // fall through to local lock
        }
    }
    if (!tryLocalLock(batchKey)) { return false; }
    await fn();
    return true;
}

function canPlayNow() {
    if (!state.enabled) { return false; }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        // Prefer visible tab; hidden tabs can still be the only tab, but avoid noisy background playback.
        // If it's the only tab there's no rival; we still allow.
    }
    return true;
}

async function playOnceForIds(ids) {
    if (!ids.length) { return; }
    if (!state.enabled) { markHandled(ids); broadcastHandled(ids); return; }
    const a = getAudio();
    if (!a) { markHandled(ids); broadcastHandled(ids); return; }
    // Don't replay old notifications; mark as handled even if playback is blocked.
    const batchKey = ids.slice().sort().join('|').slice(0, 120);
    await withPlaybackClaim(batchKey, async () => {
        // Another tab may have handled them between claim and now.
        const pending = ids.filter((id) => !isHandled(id));
        if (!pending.length) { return; }
        markHandled(pending);
        broadcastHandled(pending);
        if (!canPlayNow()) { return; }
        try {
            syncVolume();
            a.pause();
            a.currentTime = 0;
            await a.play();
        } catch (e) {
            // Autoplay blocked or playback failed; do not throw, do not retry old notifications.
        }
    });
    // Ensure handled even if claim path skipped.
    const still = ids.filter((id) => !isHandled(id));
    if (still.length) { markHandled(still); broadcastHandled(still); }
}

function idsFromItems(items) {
    if (!Array.isArray(items)) { return []; }
    const out = [];
    for (const item of items) {
        if (item && typeof item.id === 'string' && item.id) { out.push(item.id); }
    }
    return out;
}

export function initNotificationSound() {
    if (state.started || typeof window === 'undefined') { return; }
    state.started = true;
    ensureUser();
    setupChannel();
    unlockOnGesture();
    // Load preference early (non-blocking).
    if (!state.prefsLoaded) { loadPrefs().catch(() => {}); }
}

export function setNotificationSoundEnabled(enabled) {
    state.enabled = Boolean(enabled);
    state.enabledTouched = true;
    if (!ensureUser()) { return; }
    // Re-enabling must not replay previously received notifications.
    // Mark all currently seen IDs as handled baseline.
    if (state.enabled) {
        markHandled([...state.seen]);
        broadcastHandled([...state.seen]);
    }
}

export function setNotificationSoundVolume(volume) {
    state.volume = clampVolume(volume);
    syncVolume();
    if (!ensureUser()) { return; }
    try { localStorage.setItem(key('volume'), String(state.volume)); } catch (e) { /* ignore */ }
}

export function getNotificationSoundVolume() {
    return state.volume;
}

export async function testNotificationSound() {
    const a = getAudio();
    if (!a) { throw new Error('Notification sound is unavailable.'); }
    syncVolume();
    a.pause();
    a.currentTime = 0;
    await a.play(); // let caller show error if blocked
}

function baseline(items) {
    const ids = idsFromItems(items);
    ids.forEach((id) => state.seen.add(id));
    // Existing notifications at baseline are not "new" for sound.
    markHandled(ids);
    state.baselineDone = true;
}

/**
 * Called by serverNotifications after sync.
 * @param {{items:Array, unread?:number, reset?:boolean}} payload
 * @param {{baseline?:boolean}} options
 */
export function handleServerNotificationSync(payload, options = {}) {
    try {
        if (!state.started) { initNotificationSound(); }
        if (!ensureUser()) { return; }
        const items = Array.isArray(payload && payload.items) ? payload.items : [];
        const doBaseline = Boolean(options.baseline) || !state.baselineDone;

        if (doBaseline) {
            baseline(items);
            return;
        }

        const fresh = [];
        for (const item of items) {
            const id = item && typeof item.id === 'string' ? item.id : '';
            if (!id) { continue; }
            const wasSeen = state.seen.has(id);
            state.seen.add(id);
            // Only genuinely new unread notifications trigger sound.
            if (!wasSeen && item.unread === true && !isHandled(id)) {
                fresh.push(id);
            } else if (!wasSeen) {
                // Seen for the first time but not unread/new-sound-worthy (e.g. read-state change on unseen cache miss): mark handled.
                markHandled([id]);
            }
        }

        if (fresh.length) {
            // One sound per batch.
            void playOnceForIds(fresh);
        }
    } catch (e) {
        // Never break notifications.
        console.error('Notification sound error:', e);
    }
}

export function refreshNotificationSoundPreference() {
    if (!ensureUser()) { return Promise.resolve(); }
    return loadPrefs().catch(() => {});
}
