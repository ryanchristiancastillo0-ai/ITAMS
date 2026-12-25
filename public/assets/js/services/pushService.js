/*
 * Web Push browser integration: service worker registration, permission handling, subscription lifecycle and
 * synchronisation with the existing server API (/api/push/*). Never requests permission automatically.
 * The server notification database stays authoritative; this module only manages device subscriptions.
 */
import { api, csrfToken } from './api.js';

const SW_URL = '/sw.js';
let registrationPromise = null;

export function isSupported() {
    return typeof window !== 'undefined'
        && window.isSecureContext === true
        && 'serviceWorker' in navigator
        && 'PushManager' in window
        && 'Notification' in window;
}

export function isInsecureConnection() {
    return typeof window !== 'undefined' && window.isSecureContext !== true;
}

/** iOS/iPadOS only allows Web Push in Home Screen web apps (standalone display mode). */
export function isIosNeedsInstall() {
    const ua = navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    return ios && !standalone;
}

export function getPermission() {
    return isSupported() ? Notification.permission : 'unsupported';
}

export async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) { return null; }
    if (!registrationPromise) {
        registrationPromise = navigator.serviceWorker.register(SW_URL, { scope: '/', updateViaCache: 'none' }).catch((err) => {
            registrationPromise = null;
            throw err;
        });
    }
    return registrationPromise;
}

async function existingRegistration() {
    if (!('serviceWorker' in navigator)) { return null; }
    try { return (await navigator.serviceWorker.getRegistration('/')) || null; } catch (e) { return null; }
}

/** Registration with an active worker (PushManager.subscribe requires an active Service Worker). */
async function activeRegistration() {
    const reg = await registerServiceWorker();
    if (!reg) { return null; }
    return await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => setTimeout(() => resolve(reg), 8000)),
    ]);
}

async function getSubscription() {
    const reg = await existingRegistration();
    if (!reg || !reg.pushManager) { return null; }
    try { return await reg.pushManager.getSubscription(); } catch (e) { return null; }
}

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) { out[i] = raw.charCodeAt(i); }
    return out;
}

async function endpointHash(sub) {
    const endpoint = sub && sub.endpoint ? sub.endpoint : '';
    if (!endpoint || !window.crypto || !window.crypto.subtle) { return ''; }
    const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function deviceInfo() {
    const ua = navigator.userAgent || '';
    let browser = 'Browser';
    if (/Edg\//.test(ua)) { browser = 'Edge'; }
    else if (/Firefox\//.test(ua)) { browser = 'Firefox'; }
    else if (/Chrome\//.test(ua)) { browser = 'Chrome'; }
    else if (/Safari\//.test(ua)) { browser = 'Safari'; }
    const platform = navigator.platform || '';
    const device = /Win/.test(platform) ? 'Windows device' : /Mac/.test(platform) ? 'Mac' : /Android/.test(ua) ? 'Android device' : /iPhone|iPad|iPod/.test(ua) ? 'iOS device' : /Linux/.test(platform) ? 'Linux device' : 'This device';
    return { browser: browser.slice(0, 80), device: device.slice(0, 120) };
}

/** Current status for the settings page and startup sync: server config, account switch, and this browser's subscription. */
export async function fetchPushStatus() {
    const sub = await getSubscription();
    const hash = sub ? await endpointHash(sub) : '';
    const status = await api.get('/push/status' + (hash ? '?endpoint_hash=' + encodeURIComponent(hash) : ''));
    return { ...status, endpointHash: hash, hasBrowserSubscription: Boolean(sub), permission: getPermission() };
}

/**
 * Enable push on this device. Must be called from a click/tap: permission is requested first, before any await,
 * so the browser still sees a direct user gesture.
 */
export async function enablePush() {
    if (!isSupported()) { throw new Error('Push notifications are unavailable in this browser.'); }
    if (isIosNeedsInstall()) { throw new Error('On iPhone and iPad, add ITAMS to your Home Screen first to enable push notifications.'); }
    if (Notification.permission === 'denied') { throw new Error('Notifications are blocked. Enable them in your browser\'s site settings.'); }
    const permissionResult = await Notification.requestPermission();
    if (permissionResult !== 'granted') {
        throw new Error(permissionResult === 'denied'
            ? 'Notifications are blocked. Enable them in your browser\'s site settings.'
            : 'Notification permission was not granted.');
    }
    const config = await api.get('/push/public-key');
    if (!config.enabled || !config.publicKey) { throw new Error('Push notifications are disabled by the administrator.'); }
    const reg = await activeRegistration();
    if (!reg || !reg.pushManager) { throw new Error('Push notifications are unavailable in this browser.'); }
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(config.publicKey) });
    }
    const supported = Array.isArray(window.PushManager.supportedContentEncodings) ? window.PushManager.supportedContentEncodings : [];
    if (supported.length && !supported.includes('aes128gcm')) { throw new Error('This browser does not support modern Web Push encryption.'); }
    const json = typeof sub.toJSON === 'function' ? sub.toJSON() : { keys: {} };
    const keys = json.keys || {};
    const label = deviceInfo();
    await api.post('/push/subscribe', {
        endpoint: sub.endpoint,
        expirationTime: sub.expirationTime || null,
        keys: { p256dh: keys.p256dh, auth: keys.auth },
        content_encoding: 'aes128gcm',
        device_name: label.device,
        browser_name: label.browser,
    });
    return fetchPushStatus();
}

/** Disable push on THIS device only; other devices stay registered. */
export async function disablePush() {
    const sub = await getSubscription();
    const hash = sub ? await endpointHash(sub) : '';
    if (!sub && !hash) { return fetchPushStatus(); }
    await api.post('/push/unsubscribe', sub ? { endpoint: sub.endpoint, endpoint_hash: hash } : { endpoint_hash: hash });
    if (sub) { try { await sub.unsubscribe(); } catch (e) { /* server already revoked this endpoint */ } }
    return fetchPushStatus();
}

/** Queue a test push for the current device. The worker delivers it; nothing is claimed as delivered here. */
export async function sendTestNotification() {
    const sub = await getSubscription();
    const hash = sub ? await endpointHash(sub) : '';
    return api.post('/push/test', hash ? { endpoint_hash: hash } : {});
}

/** Best-effort cleanup on sign-out: revoke this browser's association server-side, close stale notifications. */
export async function prepareLogout() {
    try {
        const reg = await existingRegistration();
        if (reg) {
            const sub = await reg.pushManager.getSubscription().catch(() => null);
            if (sub) {
                const hash = await endpointHash(sub);
                fetch('/api/push/unsubscribe', {
                    method: 'POST',
                    credentials: 'same-origin',
                    keepalive: true,
                    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
                    body: JSON.stringify({ endpoint: sub.endpoint, endpoint_hash: hash }),
                }).catch(() => {});
            }
            try { (await reg.getNotifications()).forEach((n) => n.close()); } catch (e) { /* not supported */ }
        }
    } catch (e) { /* logout must never be blocked */ }
}

/** Re-register a rotated browser subscription when the server still knows this device. */
async function resyncRotatedSubscription() {
    try {
        const reg = await activeRegistration();
        if (!reg || !reg.pushManager) { return; }
        const sub = await reg.pushManager.getSubscription();
        if (!sub) { return; }
        const config = await api.get('/push/public-key');
        if (!config.enabled || !config.publicKey) { return; }
        const json = typeof sub.toJSON === 'function' ? sub.toJSON() : { keys: {} };
        const keys = json.keys || {};
        const label = deviceInfo();
        await api.post('/push/subscribe', {
            endpoint: sub.endpoint, expirationTime: sub.expirationTime || null,
            keys: { p256dh: keys.p256dh, auth: keys.auth },
            content_encoding: 'aes128gcm',
            device_name: label.device, browser_name: label.browser,
        });
        window.dispatchEvent(new CustomEvent('itams:push-changed', { detail: { resynced: true } }));
    } catch (e) { /* next settings visit can retry */ }
}

let started = false;

/** Called once per page from main.js. Registers nothing with the push service and never prompts for permission. */
export function initPush() {
    if (started || typeof window === 'undefined') { return; }
    started = true;
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', (event) => {
            const data = event.data || {};
            if (data.type === 'itams:push') {
                window.dispatchEvent(new CustomEvent('itams:push', { detail: data }));
            } else if (data.type === 'itams:push-subscription-change') {
                resyncRotatedSubscription();
            } else if (data.type === 'itams:navigate' && typeof data.url === 'string') {
                window.location.assign(data.url);
            }
        });
    }
    // Logout: revoke this browser's server-side association without blocking the sign-out form.
    document.addEventListener('submit', (e) => {
        const form = e.target;
        if (form instanceof HTMLFormElement && form.getAttribute('action') === '/logout') { prepareLogout(); }
    }, true);

    if (!isSupported()) { return; }
    if (getPermission() === 'granted') {
        existingRegistration().then(async (reg) => {
            if (!reg || !reg.pushManager) { return; }
            const sub = await reg.pushManager.getSubscription().catch(() => null);
            if (!sub) { return; }
            fetchPushStatus().catch(() => {});
        });
    }
    let lastSync = 0;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || getPermission() !== 'granted') { return; }
        const now = Date.now();
        if (now - lastSync < 300000) { return; } // at most once per 5 minutes
        lastSync = now;
        existingRegistration().then(async (reg) => {
            if (!reg || !reg.pushManager) { return; }
            const sub = await reg.pushManager.getSubscription().catch(() => null);
            if (sub) { fetchPushStatus().catch(() => {}); }
        });
    });
}
