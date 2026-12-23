/* ITAMS service worker.
 * Handles Web Push display and notification clicks only. No caching, no fetch interception, no polling:
 * notification data stays in the existing in-app database and pages keep their own refresh behaviour. */
'use strict';

const DEFAULT_ICON = '/assets/images/notification-icon.png';
const DEFAULT_URL = '/notifications';

self.addEventListener('install', (event) => { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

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
