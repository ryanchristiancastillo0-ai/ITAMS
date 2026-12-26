/* ITAMS service worker.
 * Owns two things:
 *   1. Web Push display, notification clicks and subscription rotation (unchanged from the push-only worker).
 *   2. A deliberately narrow PWA cache: cache-first only for immutable/versioned public assets (icons, local fonts,
 *      versioned static images and versioned CSS/JS/ES modules), network-first for unversioned public assets, and an
 *      offline fallback page for failed navigations only. No HTML pages, API responses, auth pages, private data or
 *      writes are cached. */
'use strict';

const VERSION = 'v1.1.0';
const CACHE_PREFIX = 'itams-';
const STATIC_CACHE = 'itams-static-' + VERSION;
const RUNTIME_CACHE = 'itams-runtime-' + VERSION;
const OFFLINE_URL = '/offline.html';
const DEFAULT_ICON = '/assets/images/notification-icon.png';
const DEFAULT_URL = '/notifications';

const PRECACHE_URLS = [
    OFFLINE_URL,
    '/assets/icons/icon-192.png',
    '/assets/icons/icon-512.png',
    '/assets/icons/icon-maskable-512.png',
    '/assets/icons/apple-touch-icon-180.png',
    '/assets/fonts/dm-sans/DMSans-latin.woff2',
    '/assets/fonts/dm-sans/DMSans-latin-ext.woff2',
    '/assets/images/notification-icon.png',
];

/* ---------- Service worker lifecycle & update coordination ---------- */

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(STATIC_CACHE);
        await Promise.all(PRECACHE_URLS.map((url) => precacheOne(cache, url)));
        // Do not skipWaiting automatically: the page offers "Application update available." [Update Now] [Later].
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keep = [STATIC_CACHE, RUNTIME_CACHE];
        const keys = await caches.keys();
        await Promise.all(keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && !keep.includes(key))
            .map((key) => caches.delete(key)));
        await self.clients.claim();
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of list) {
            try { client.postMessage({ type: 'itams:sw-activated', version: VERSION }); } catch (e) { /* ignore */ }
        }
    })());
});

self.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'itams:get-version') {
        const reply = { type: 'itams:version', version: VERSION };
        if (event.ports && event.ports[0]) { event.ports[0].postMessage(reply); }
        else if (event.source) { try { event.source.postMessage(reply); } catch (e) { /* ignore */ } }
    } else if (data.type === 'itams:skip-waiting') {
        self.skipWaiting();
    }
});

/* ---------- Caching helpers ---------- */

function isChallengePage(text) {
    return /__test|aes\.js/i.test(text);
}

function mimeOf(response) {
    return (response.headers.get('content-type') || '').toLowerCase();
}

function isPublicStaticImage(pathname) {
    return pathname.startsWith('/assets/images/auth/')
        || pathname.startsWith('/assets/images/dashboard/')
        || pathname.startsWith('/assets/images/errors/')
        || pathname.startsWith('/assets/images/illustrations/')
        || pathname.startsWith('/assets/images/placeholders/');
}

function isCacheableResponse(url, response, allowHtml = false) {
    if (!response || !response.ok || response.status !== 200 || response.type !== 'basic' || response.redirected) { return false; }
    const ct = mimeOf(response);
    if (!ct) { return false; }
    if (ct.includes('text/html') && !allowHtml) { return false; }
    // Respect explicit privacy/caching policies: never store responses marked private or no-store.
    const cc = (response.headers.get('cache-control') || '').toLowerCase();
    if (/\b(no-store|private)\b/.test(cc)) { return false; }
    if ((response.headers.get('vary') || '').trim() === '*') { return false; }
    const path = url.pathname.toLowerCase();
    if (path.endsWith('.css')) { return ct.includes('text/css'); }
    if (path.endsWith('.js') || path.endsWith('.mjs')) { return /javascript|ecmascript/.test(ct); }
    if (/\.(png|jpe?g|webp|gif|svg|avif|ico)$/.test(path)) { return ct.startsWith('image/'); }
    if (/\.(woff2?|ttf|otf|eot)$/.test(path)) { return /font|application\/(x-)?font|octet-stream/.test(ct); }
    if (/\.(mp3|ogg|wav|m4a)$/.test(path)) { return ct.startsWith('audio/') || ct.includes('octet-stream'); }
    return true;
}

async function precacheOne(cache, url) {
    try {
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (!isCacheableResponse(new URL(url, self.location.origin), response, url === OFFLINE_URL)) { return; }
        if (url === OFFLINE_URL) {
            if (!mimeOf(response).includes('text/html') || !response.ok || response.status !== 200 || response.redirected) { return; }
            const html = await response.clone().text();
            // Never cache a hosting challenge page as the offline fallback.
            if (isChallengePage(html) || !html.includes('data-itams-offline')) { return; }
        }
        await cache.put(url, response);
    } catch (e) { /* precache is best-effort; install must still succeed */ }
}

function isCacheFirstAsset(url) {
    const p = url.pathname;
    if (p.startsWith('/assets/icons/')) { return true; }
    if (p.startsWith('/assets/fonts/')) { return true; }
    if (p.startsWith('/assets/vendor/bootstrap-icons/font/fonts/')) { return true; }
    if (p === DEFAULT_ICON) { return true; }
    // image_url() adds ?v=<filemtime>; only versioned images from the known public illustration folders are immutable.
    // Anything else under /assets/images/ (or elsewhere) is not intercepted/cached by the worker.
    if (url.searchParams.has('v') && isPublicStaticImage(p)) { return true; }
    // Versioned CSS/JS/ES modules are immutable by contract: changing a file changes its ?v= URL, so an exact
    // cache match (including the query string) can never return an older version for a newer request.
    if (url.searchParams.has('v') && /\.(css|js|mjs)$/i.test(p)) { return true; }
    return false;
}

function isNetworkFirstAsset(url, request) {
    if (!url.pathname.startsWith('/assets/')) { return false; }
    if (isCacheFirstAsset(url)) { return false; }
    if (request.destination === 'style' || request.destination === 'script' || request.destination === 'worker' || request.destination === 'sharedworker') { return true; }
    if (/\.(css|js|mjs)$/i.test(url.pathname)) { return true; }
    if (url.pathname.startsWith('/assets/images/') && !isPublicStaticImage(url.pathname)) { return false; }
    return url.pathname.startsWith('/assets/css/')
        || url.pathname.startsWith('/assets/js/')
        || url.pathname.startsWith('/assets/vendor/')
        || url.pathname.startsWith('/assets/images/')
        || url.pathname.startsWith('/assets/sounds/');
}

function isPrivateRequest(url) {
    const p = url.pathname.toLowerCase();
    return p === '/api' || p.startsWith('/api/')
        || p === '/login' || p === '/logout'
        || p === '/forgot-password' || p.startsWith('/forgot-password/')
        || p === '/reset-password' || p.startsWith('/reset-password/');
}

/**
 * Meaningful 503 for an uncached asset when the network request fails (offline, blocked or timed out).
 * Returning a Response keeps the promise chain settled (no unhandled rejection) and never masks the failure
 * with an empty JavaScript file or the offline HTML page.
 */
function offlineAssetResponse(url) {
    const kind = url && /\.[a-z0-9]+$/i.test(url.pathname) ? url.pathname.split('.').pop().toLowerCase() : 'asset';
    return new Response('ITAMS: ' + kind + ' resource unavailable offline (' + (url ? url.pathname : 'unknown') + ').', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-ITAMS-Offline': '1',
        },
    });
}

function isHtmlBody(text) {
    return /^\uFEFF?\s*</.test(text);
}

/** Reject HTML error/challenge pages even when hosted with a JavaScript or CSS MIME type. */
async function rejectHtmlForScriptOrStyle(url, response) {
    const kind = expectedAssetKind(url);
    if (!kind) { return null; }
    if (mimeOf(response).includes('text/html')) { return contentMismatchResponse(url, kind); }
    if (response.ok && response.status === 200 && !response.redirected) {
        try {
            const text = await response.clone().text();
            if (isHtmlBody(text)) { return contentMismatchResponse(url, kind); }
        } catch (e) { /* body unreadable: normal response validation still applies */ }
    }
    return null;
}

async function deleteCachedRequest(request) {
    try {
        const keys = await caches.keys();
        await Promise.all(keys
            .filter((key) => key.startsWith(CACHE_PREFIX))
            .map(async (key) => {
                const cache = await caches.open(key);
                await cache.delete(request);
            }));
    } catch (e) { /* cache unavailable: ignore */ }
}

async function cacheFirst(request) {
    const url = new URL(request.url);
    let cached = null;
    try { cached = await caches.match(request); } catch (e) { cached = null; }
    // Validate the exact cached URL (including ?v=) before returning it; discard invalid legacy entries.
    if (cached && isCacheableResponse(url, cached)) { return cached; }
    if (cached) { await deleteCachedRequest(request); }
    try {
        const response = await fetch(request);
        const rejected = await rejectHtmlForScriptOrStyle(url, response);
        if (rejected) { return rejected; }
        if (isCacheableResponse(url, response)) {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
    } catch (e) {
        // Network unavailable and nothing cached: settle with a diagnostic 503 instead of rejecting.
        return offlineAssetResponse(new URL(request.url));
    }
}

/** Expected content family for a module/stylesheet request, used to reject HTML error pages. */
function expectedAssetKind(url) {
    const p = url.pathname.toLowerCase();
    if (p.endsWith('.js') || p.endsWith('.mjs')) { return 'script'; }
    if (p.endsWith('.css')) { return 'style'; }
    return '';
}

function contentMismatchResponse(url, kind) {
    return new Response('ITAMS: ' + kind + ' request for ' + url.pathname + ' returned HTML instead of ' + kind + ' (hosting verification page or server error).', {
        status: 502,
        statusText: 'Bad Gateway',
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-ITAMS-Content-Mismatch': '1',
        },
    });
}

async function networkFirstAsset(request) {
    try {
        // Revalidate so a newly deployed asset is picked up even when the browser HTTP cache is warm.
        const response = await fetch(request, { cache: 'no-cache' });
        const url = new URL(request.url);
        const responseType = (response.headers.get('content-type') || '').toLowerCase();
        // Never hand an HTML challenge/error page to a module loader as JavaScript/CSS, and never cache it.
        if (expectedAssetKind(url) && responseType.includes('text/html')) {
            return contentMismatchResponse(url, expectedAssetKind(url));
        }
        const rejected = await rejectHtmlForScriptOrStyle(url, response);
        if (rejected) { return rejected; }
        if (isCacheableResponse(url, response)) {
            try {
                const cache = await caches.open(RUNTIME_CACHE);
                await cache.put(request, response.clone());
            } catch (e) { /* cache quota / private mode: still return the network response */ }
        }
        return response;
    } catch (e) {
        const url = new URL(request.url);
        let cached = null;
        try { cached = await caches.match(request); } catch (cacheErr) { cached = null; }
        if (cached && isCacheableResponse(url, cached)) { return cached; }
        if (cached) { await deleteCachedRequest(request); }
        // No cached copy: return a clear 503 Response instead of throwing an unhandled TypeError.
        return offlineAssetResponse(url);
    }
}

async function offlineFallback() {
    const cached = await caches.match(OFFLINE_URL, { cacheName: STATIC_CACHE }) || await caches.match(OFFLINE_URL);
    if (cached) { return cached; }
    return new Response(
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>You\'re offline · ITAMS</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f6f8fa;color:#171a21;padding:24px;text-align:center"><main><h1>You\'re offline</h1><p>Check your internet connection and try again.</p><button type="button" onclick="location.reload()">Retry</button></main></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
}

async function handleNavigation(request) {
    try {
        // Network-only for every navigation: pages, auth, API-backed content and redirects are never cached.
        return await fetch(request, { cache: 'no-store' });
    } catch (e) {
        return offlineFallback();
    }
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') { return; }
    let url;
    try { url = new URL(request.url); } catch (e) { return; }
    if (url.origin !== self.location.origin) { return; }
    if (request.headers.has('range')) { return; }

    if (request.mode === 'navigate') {
        event.respondWith(handleNavigation(request));
        return;
    }
    if (isPrivateRequest(url)) { return; }
    if (!url.pathname.startsWith('/assets/')) { return; }

    if (isCacheFirstAsset(url)) {
        event.respondWith(cacheFirst(request));
        return;
    }
    if (isNetworkFirstAsset(url, request)) {
        event.respondWith(networkFirstAsset(request));
    }
});

/* ---------- Web Push (preserved behaviour) ---------- */

/** Only internal, single-slash paths are trusted destinations (prevents open redirects). */
function safePath(value) {
    if (typeof value !== 'string' || value === '' || value.length > 300) { return DEFAULT_URL; }
    if (!/^\/(?!\/)[A-Za-z0-9\-_/.?=&%#]*$/.test(value)) { return DEFAULT_URL; }
    if (value.includes('..')) { return DEFAULT_URL; }
    return value;
}

function normalizePayload(raw) {
    let data = raw;
    if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch (e) { data = { body: data }; }
    }
    if (!data || typeof data !== 'object') { data = {}; }
    const id = data.notification_id !== undefined && data.notification_id !== null ? String(data.notification_id) : '';
    const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 120) : 'ITAMS notification';
    const body = typeof data.body === 'string' ? data.body.slice(0, 200) : '';
    const icon = typeof data.icon === 'string' && /^\/[A-Za-z0-9\-_/.]+$/.test(data.icon) ? data.icon : DEFAULT_ICON;
    const url = safePath(data.url);
    const tag = typeof data.tag === 'string' && data.tag !== '' ? data.tag.slice(0, 120) : (id ? 'itams-notification-' + id : 'itams-notification');
    return { id, title, body, icon, url, tag, type: typeof data.type === 'string' ? data.type.slice(0, 40) : '' };
}

function notifyClients(message) {
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
        for (const client of list) {
            try { client.postMessage(message); } catch (e) { /* ignore */ }
        }
    });
}

self.addEventListener('push', (event) => {
    let raw = null;
    try { raw = event.data ? event.data.json() : null; } catch (e) {
        try { raw = { body: event.data ? event.data.text() : '' }; } catch (err) { raw = null; }
    }
    const p = normalizePayload(raw);
    const options = {
        body: p.body,
        icon: p.icon,
        badge: p.icon,
        tag: p.tag,
        renotify: false,
        requireInteraction: false,
        data: { url: p.url, notification_id: p.id, type: p.type },
    };
    event.waitUntil(Promise.all([
        self.registration.showNotification(p.title, options),
        notifyClients({ type: 'itams:push', notification_id: p.id, title: p.title, body: p.body, url: p.url, tag: p.tag }),
    ]));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const path = safePath(event.notification.data && event.notification.data.url);
    const target = new URL(path, self.location.origin).href;
    event.waitUntil((async () => {
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of list) {
            try {
                if (new URL(client.url).origin !== self.location.origin) { continue; }
                const focused = await client.focus();
                const navigated = await focused.navigate(target).catch(() => null);
                if (navigated) { return; }
                client.postMessage({ type: 'itams:navigate', url: path });
                return;
            } catch (e) { /* try the next client */ }
        }
        await self.clients.openWindow(target);
    })());
});

/* The browser rotated the subscription in the background. The page re-registers it with the server using its
 * CSRF token; if no page is open, the settings page will synchronise on next visit. */
self.addEventListener('pushsubscriptionchange', (event) => {
    event.waitUntil(notifyClients({ type: 'itams:push-subscription-change' }));
});
