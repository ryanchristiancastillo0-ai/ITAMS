/*
 * Notifications shown in the bell/dropdown and the Notifications page.
 *  - Server notifications (notifications table through /api/notifications) are the source of truth.
 *  - Notices raised by the browser demo store (services that have not moved to the API yet) stay visible too,
 *    merged and de-duplicated against server rows with the same type + text.
 * View ids are namespaced ('S:' server, 'D:' demo) so the two id spaces can never collide.
 */
import { getState, getActor, transact } from './store.js';
import { nextRef } from './txCommon.js';
import { maskRecordUrl } from '../core/idMask.js';
import {
    serverNotificationsState, markServerRead, markServerUnread, markAllServerRead,
} from './serverNotifications.js';

export const TYPES = {
    request: 'Requests', assignment: 'Assignments', return: 'Returns', incident: 'Issues',
    clearance: 'Clearance', retirement: 'Retirement', stock: 'Stock alerts', count: 'Inventory counts',
    warranty: 'Warranty alerts', repair: 'Repairs', system: 'System',
};

/** Where a notice leads for the viewer. `path` is portal-relative; employees get their own destination. */
export function noticeHref(n, roleId, prefix) {
    if (roleId === 'employee') { return maskRecordUrl('/employee' + (n.employeePath || '/notifications')); }
    return maskRecordUrl('/' + prefix + (n.path || '/notifications'));
}

const NOTIFICATION_CATEGORIES = ['information', 'success', 'warning', 'critical', 'assignment', 'pending', 'system', 'rejection'];
const NOTIFICATION_PRIORITIES = ['low', 'normal', 'high', 'urgent'];

/** Add a notice to a draft state (call inside transact). Deduplicates identical open notices. */
export function pushNotice(d, {
    toId = null, toRole = null, type, text, message = null, path = '', employeePath = '',
    category = 'information', priority = 'normal', eventKey = '', referenceType = null, referenceId = null,
}) {
    d.notifications = d.notifications || [];
    if (d.notifications.some((n) => n.text === text && n.toId === toId && n.toRole === toRole && n.path === path && n.at.slice(0, 10) === d.today)) { return null; }
    const id = nextRef(d.notifications, 'NTF-');
    const safeCategory = NOTIFICATION_CATEGORIES.includes(category) ? category : 'information';
    const safePriority = NOTIFICATION_PRIORITIES.includes(priority) ? priority : 'normal';
    const safeEvent = typeof eventKey === 'string' && eventKey.trim() ? eventKey.trim().slice(0, 120) : ('demo.' + (type || 'system') + ':' + id);
    d.notifications.push({
        id, toId, toRole, type, category: safeCategory, priority: safePriority, eventKey: safeEvent,
        referenceType, referenceId, text, message, path, employeePath,
        at: d.today + 'T' + new Date().toISOString().slice(11, 19) + 'Z', byId: (getActor() || {}).id || null,
    });
    return id;
}

const mineFor = (s, a) => s.notifications.filter((n) => (n.toId && n.toId === a.id) || (n.toRole && n.toRole === a.roleId));
const mutedOf = (s, id) => ((s.settings && s.settings.prefs && s.settings.prefs[id]) || {}).muted || [];

/** Raw demo-store notices for the signed-in identity (kept for demo-only workflows). */
function demoNotifications() {
    const s = getState(), a = getActor();
    if (!a) { return []; }
    const read = new Set((s.notificationReads || {})[a.id] || []), muted = new Set(mutedOf(s, a.id));
    return mineFor(s, a).filter((n) => !muted.has(n.type)).sort((x, y) => (y.at + y.id).localeCompare(x.at + x.id)).map((n) => ({ ...n, unread: !read.has(n.id), href: noticeHref(n, a.roleId, a.prefix) }));
}

const norm = (text) => String(text || '').trim().toLowerCase();

/** Merged notifications for the bell and the Notifications page, newest first. */
export function notificationsFor(limit = 0) {
    const srv = serverNotificationsState();
    const server = srv.items.map((n) => ({
        id: 'S:' + n.id, rawId: n.id, source: 'server', type: n.type, category: n.category, priority: n.priority, eventKey: n.eventKey || '',
        referenceType: n.referenceType || '', referenceId: n.referenceId || '',
        text: n.title, message: n.message || '', href: maskRecordUrl(n.href), at: n.createdAt,
        unread: Boolean(n.unread), byId: n.actor ? n.actor.id : null, server: n,
    }));
    const seen = new Set(server.map((n) => n.type + '|' + norm(n.text)));
    const demo = demoNotifications()
        .filter((n) => !seen.has(n.type + '|' + norm(n.text)))
        .map((n) => ({ ...n, id: 'D:' + n.id, rawId: n.id, source: 'demo' }));
    const merged = [...server, ...demo].sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')) || String(b.id).localeCompare(String(a.id)));
    return limit ? merged.slice(0, limit) : merged;
}

export function unreadCount() {
    const srv = serverNotificationsState();
    const serverUnread = srv.loaded ? srv.unread : 0;
    const serverKeys = new Set(srv.items.map((n) => n.type + '|' + norm(n.title)));
    const demoUnread = demoNotifications().filter((n) => n.unread && !serverKeys.has(n.type + '|' + norm(n.text))).length;
    return serverUnread + demoUnread;
}

function split(ids) {
    const srv = [], demo = [];
    for (const raw of ids) {
        const id = String(raw);
        if (id.startsWith('S:')) { srv.push(id.slice(2)); }
        else if (id.startsWith('D:')) { demo.push(id.slice(2)); }
        else { demo.push(id); }
    }
    return { srv, demo };
}

async function demoMarkRead(ids) {
    const a = getActor();
    if (!a || !ids.length) { return; }
    return transact((d) => {
        d.notificationReads = d.notificationReads || {};
        const set = new Set(d.notificationReads[a.id] || []);
        const mine = new Set(mineFor(d, a).map((n) => n.id));
        ids.filter((i) => mine.has(i)).forEach((i) => set.add(i));
        d.notificationReads[a.id] = [...set];
    });
}

async function demoMarkUnread(ids) {
    const a = getActor();
    if (!a || !ids.length) { return; }
    const mineIds = new Set(mineFor(getState(), a).map((n) => n.id));
    const drop = new Set(ids.filter((i) => mineIds.has(i)));
    return transact((d) => {
        d.notificationReads = d.notificationReads || {};
        d.notificationReads[a.id] = (d.notificationReads[a.id] || []).filter((x) => !drop.has(x));
    });
}

/** Accepts one id or a list of view ids ('S:NTF-…' / 'D:NTF-…' / legacy demo id). */
export async function markRead(ids) {
    const list = Array.isArray(ids) ? ids : [ids];
    const { srv, demo } = split(list);
    await Promise.all([
        srv.length ? markServerRead(srv) : Promise.resolve(),
        demo.length ? demoMarkRead(demo) : Promise.resolve(),
    ]);
}

export async function markUnread(ids) {
    const list = Array.isArray(ids) ? ids : [ids];
    const { srv, demo } = split(list);
    await Promise.all([
        srv.length ? markServerUnread(srv) : Promise.resolve(),
        demo.length ? demoMarkUnread(demo) : Promise.resolve(),
    ]);
}

export async function markAllRead() {
    const { demo } = split(notificationsFor().map((n) => n.id));
    await Promise.all([
        markAllServerRead(),
        demo.length ? demoMarkRead(demo) : Promise.resolve(),
    ]);
}
