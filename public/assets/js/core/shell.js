/* Behaviour of the shared sidebar/topbar: notification bell, live badges, role-aware search. */
import { subscribe, reload } from '../services/store.js';
import { notificationsFor, unreadCount, markRead, markAllRead, TYPES } from '../services/notificationService.js';
import { getNotificationAppearance, notificationIcon, notificationLabel, typeIcon, typeLabel } from './notifications/categories.js';
import { subscribeServerNotifications, startServerNotificationSync } from '../services/serverNotifications.js';
import { initNotificationSound } from './notification-sound.js';
import { search } from '../services/searchService.js';
import { can } from '../services/access.js';
import { getState } from '../services/store.js';
import { h } from './dom.js';
import { api } from '../services/api.js';

const STORE_KEY = 'itams.demo.v1';

function ago(iso) {
    const s = getState();
    const d = new Date(iso), now = new Date(s.today + 'T23:59:59Z');
    const mins = Math.round((now - d) / 60000);
    if (mins < 60 * 24) { return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' }); }
    const days = Math.floor(mins / 1440);
    return days === 1 ? 'Yesterday' : days < 7 ? days + ' days ago' : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
}

let serverCounters = null;

function localCounters() {
    const s = getState();
    const out = { notifications: unreadCount() };
    if (can('requests.review')) { out.requests = (s.requests || []).filter((r) => r.status === 'Pending').length; }
    if (can('returns.process')) { out.returns = (s.returns || []).filter((r) => r.status === 'Pending').length; }
    if (can('incidents.manage')) { out.incidents = (s.incidents || []).filter((i) => i.status === 'Open').length; }
    return out;
}

function counters() {
    return { ...localCounters(), ...(serverCounters || {}) };
}

async function refreshServerCounters() {
    try {
        serverCounters = await api.get('/shell/counters');
    } catch (e) {
        // Keep local/mock fallback if API is unavailable.
    }
}

function paintBadges() {
    const c = counters();
    document.querySelectorAll('[data-badge]').forEach((el) => {
        const n = c[el.dataset.badge] || 0;
        el.hidden = n === 0; el.textContent = n > 99 ? '99+' : String(n);
        el.setAttribute('aria-label', n + ' pending');
    });
}

function paintBell() {
    const list = document.querySelector('[data-notif-list]');
    const dot = document.querySelector('[data-notif-dot]');
    if (!list) { return; }
    const items = notificationsFor(6);
    if (dot) { dot.hidden = unreadCount() === 0; }
    if (!items.length) { list.replaceChildren(h('li', { class: 'notif notif--empty' }, h('span', { class: 'notif__text', text: 'You are all caught up.' }))); return; }
    list.replaceChildren(...items.map((n) => {
        const appearance = getNotificationAppearance(n);
        return h('li', { class: 'notif' + (n.unread ? ' is-unread' : ''), 'data-notif': n.id, 'data-variant': appearance.variant },
            h('a', { class: 'notif__body', href: n.href, onclick: () => { if (n.unread) { markRead([n.id]); } } },
                notificationIcon(n, 'notif__icon'),
                h('span', { class: 'notif__content' },
                    h('span', { class: 'notif__text', text: n.text }),
                    n.message && n.message !== n.text ? h('span', { class: 'notif__message', text: n.message }) : null,
                    h('span', { class: 'notif__meta' },
                        h('span', { class: 'notif__kind', text: TYPES[n.type] || typeLabel(n.type) }),
                        notificationLabel(n),
                        h('span', { class: 'notif__time', text: ago(n.at) })))));
    }));
}

export function paintShell() { try { paintBadges(); paintBell(); } catch (e) { console.error(e); } }

export function initShell() {
    paintShell();
    refreshServerCounters().then(paintBadges).catch(() => {});
    initNotificationSound();
    subscribe(paintShell);
    subscribeServerNotifications(() => { paintShell(); refreshServerCounters().then(paintBadges).catch(() => {}); });
    startServerNotificationSync();
    const all = document.querySelector('[data-notif-read-all]');
    if (all) { all.addEventListener('click', () => markAllRead()); }
    // Another browser tab changed the demo data: reload it so badges and the bell stay correct (open pages refresh on navigation).
    window.addEventListener('storage', (e) => { if (e.key === STORE_KEY) { reload(); } });
    // A Web Push arrived (Service Worker message): refresh the existing bell/badges without adding a polling loop.
    window.addEventListener('itams:push', () => { paintShell(); refreshServerCounters().then(paintBadges).catch(() => {}); });
    // The search box (app.js) asks for results through this hook; the data never leaves the browser.
    window.itamsSearch = (q) => search(q);
}
