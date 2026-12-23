/*
 * Display vocabulary for notifications. The semantic resolution lives in appearance.js; this module
 * only renders the returned allowlisted icon/label classes so the bell and Notifications page stay identical.
 */
import { h } from '../dom.js';
import { TYPE_ICONS, getNotificationAppearance, safeIcon } from './appearance.js';

export { TYPE_ICONS, getNotificationAppearance } from './appearance.js';

/** Resolve icon + semantic variant (kept as `tone` for existing callers). */
export function notificationVisual(n) {
    const appearance = getNotificationAppearance(n);
    return { icon: appearance.icon, tone: appearance.variant, appearance };
}

/** Icon name for a notification filter type (falls back to the bell). */
export function typeIcon(type) {
    return safeIcon(TYPE_ICONS[String(type || '')] || 'bell');
}

/** Readable fallback label for an unknown notification type. */
export function typeLabel(type) {
    const raw = String(type || '').trim();
    if (!raw) { return 'Notification'; }
    return raw.replace(/(^|[\s_-])([a-z])/g, (_, sep, ch) => (sep ? ' ' : '') + ch.toUpperCase());
}

/** Bootstrap Icons element (uses the vendored bootstrap-icons stylesheet). */
export function bootstrapIcon(name, className = '') {
    const icon = /^[a-z0-9-]+$/.test(String(name || '')) ? String(name) : 'bell';
    return h('i', { class: 'bi bi-' + icon + (className ? ' ' + className : ''), 'aria-hidden': 'true' });
}

/** Icon tile shown beside a notification (bell panel, notifications page). */
export function notificationIcon(n, className = '') {
    const appearance = getNotificationAppearance(n);
    return h('span', {
        class: 'notif-icon ' + appearance.iconClass + (className ? ' ' + className : ''),
        'aria-hidden': 'true',
        'data-variant': appearance.variant,
    }, bootstrapIcon(safeIcon(appearance.icon)));
}

/** Small semantic status label (only rendered when the resolver says it adds meaning). */
export function notificationLabel(n) {
    const appearance = getNotificationAppearance(n);
    if (!appearance.label) { return null; }
    return h('span', { class: 'notif-label ' + appearance.labelClass, text: appearance.label });
}
