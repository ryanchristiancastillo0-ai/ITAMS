/*
 * Authoritative semantic appearance for notifications (shared by the bell dropdown and Notifications page).
 * Resolution uses structured metadata first (stable eventKey, category, priority, reference/type) and only falls
 * back to legacy text patterns when older seeded rows have no structured event identifier.
 * Raw colours live in CSS design tokens (tokens.css + notifications.css); this module returns only safe,
 * allowlisted variants, icons and labels.
 */

export const VARIANTS = ['success', 'info', 'warning', 'danger', 'approval', 'maintenance', 'reminder', 'neutral'];

export const VARIANT_NAMES = {
    success: 'Success',
    info: 'Information',
    warning: 'Warning',
    danger: 'Critical',
    approval: 'Action required',
    maintenance: 'Maintenance',
    reminder: 'Reminder',
    neutral: 'Notification',
};

/** Module/type icon used when no specific event icon wins. */
export const TYPE_ICONS = {
    request: 'envelope-paper',
    assignment: 'laptop',
    return: 'arrow-return-left',
    incident: 'exclamation-triangle',
    clearance: 'shield-check',
    retirement: 'archive',
    stock: 'box-seam',
    count: 'clipboard-data',
    warranty: 'shield-exclamation',
    repair: 'wrench',
    system: 'gear',
};

/** General module fallback when a notification has no stronger structured signal. */
export const CATEGORY_VARIANTS = {
    information: 'info',
    success: 'success',
    warning: 'warning',
    critical: 'danger',
    rejection: 'danger',
    pending: 'approval',
    assignment: 'success',
    system: 'neutral',
};

export const TYPE_VARIANTS = {
    repair: 'maintenance',
    stock: 'warning',
    warranty: 'warning',
    incident: 'warning',
    system: 'neutral',
};

/** Stable business-event appearance table. Keys are eventKey prefixes before the first ':'. */
const EVENT_APPEARANCE = {
    'request.submitted': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'request.created': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'request.pending': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'request.review': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'request.approved': { variant: 'success', icon: 'check-circle', label: 'Approved' },
    'request.fulfilled': { variant: 'success', icon: 'check-circle', label: 'Completed' },
    'request.rejected': { variant: 'danger', icon: 'x-circle', label: 'Rejected' },
    'request.cancelled': { variant: 'neutral', icon: 'x-circle', label: 'Cancelled' },
    'assignment.created': { variant: 'success', icon: 'laptop', label: 'Assigned' },
    'assignment.assigned': { variant: 'success', icon: 'laptop', label: 'Assigned' },
    'assignment.disputed': { variant: 'warning', icon: 'shield-exclamation', label: 'Disputed' },
    'ack.pending': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'acknowledgement.pending': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'return.requested': { variant: 'approval', icon: 'arrow-return-left', label: 'Action Required' },
    'return.pending': { variant: 'approval', icon: 'arrow-return-left', label: 'Action Required' },
    'return.completed': { variant: 'success', icon: 'check-circle', label: 'Completed' },
    'return.received': { variant: 'success', icon: 'check-circle', label: 'Completed' },
    'loan.due': { variant: 'warning', icon: 'clock-history', label: 'Due Soon' },
    'loan.overdue': { variant: 'danger', icon: 'exclamation-octagon', label: 'Overdue', critical: true },
    'incident.reported': { variant: 'warning', icon: 'exclamation-triangle', label: 'Warning' },
    'incident.created': { variant: 'warning', icon: 'exclamation-triangle', label: 'Warning' },
    'incident.critical': { variant: 'danger', icon: 'shield-exclamation', label: 'Critical', critical: true },
    'incident.resolved': { variant: 'success', icon: 'check-circle', label: 'Resolved' },
    'repair.requested': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'repair.created': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'repair.opened': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'repair.assigned': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'repair.in_progress': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'repair.completed': { variant: 'success', icon: 'check-circle', label: 'Completed' },
    'repair.overdue': { variant: 'danger', icon: 'exclamation-octagon', label: 'Overdue', critical: true },
    'maintenance.created': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'maintenance.requested': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'maintenance.scheduled': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'maintenance.in_progress': { variant: 'maintenance', icon: 'wrench', label: 'Maintenance' },
    'maintenance.completed': { variant: 'success', icon: 'check-circle', label: 'Completed' },
    'maintenance.failed': { variant: 'danger', icon: 'exclamation-octagon', label: 'Failed', critical: true },
    'warranty.expiring': { variant: 'warning', icon: 'shield-exclamation', label: 'Expiring Soon' },
    'stock.low': { variant: 'warning', icon: 'box-seam', label: 'Low Stock' },
    'stock.out': { variant: 'danger', icon: 'box-seam', label: 'Out of Stock', critical: true },
    'stock.critical': { variant: 'danger', icon: 'box-seam', label: 'Critical', critical: true },
    'count.approval': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'count.submitted': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'count.adjustment': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'clearance.scheduled': { variant: 'info', icon: 'clipboard-data', label: null },
    'clearance.submitted': { variant: 'info', icon: 'clipboard-data', label: null },
    'clearance.verification': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'clearance.verify': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'clearance.awaiting_verification': { variant: 'approval', icon: 'clipboard-check', label: 'Action Required' },
    'clearance.approval': { variant: 'approval', icon: 'file-earmark-check', label: 'Action Required' },
    'clearance.awaiting_approval': { variant: 'approval', icon: 'file-earmark-check', label: 'Action Required' },
    'clearance.outstanding': { variant: 'warning', icon: 'exclamation-triangle', label: 'Outstanding Equipment' },
    'clearance.completed': { variant: 'success', icon: 'check-circle', label: 'Completed' },
    'clearance.approved': { variant: 'success', icon: 'check-circle', label: 'Approved' },
    'clearance.rejected': { variant: 'danger', icon: 'x-circle', label: 'Rejected' },
    'retirement.proposed': { variant: 'approval', icon: 'archive', label: 'Action Required' },
    'retirement.approved': { variant: 'success', icon: 'check-circle', label: 'Approved' },
    'retirement.completed': { variant: 'success', icon: 'check-circle', label: 'Completed' },
    'retirement.rejected': { variant: 'danger', icon: 'x-circle', label: 'Rejected' },
    'reminder.maintenance': { variant: 'reminder', icon: 'clock-history', label: 'Reminder' },
    'reminder.return': { variant: 'reminder', icon: 'clock-history', label: 'Reminder' },
    'reminder.verification': { variant: 'reminder', icon: 'clock-history', label: 'Reminder' },
    'reminder.inspection': { variant: 'reminder', icon: 'clock-history', label: 'Reminder' },
    'reminder.audit': { variant: 'reminder', icon: 'clock-history', label: 'Reminder' },
    'reminder.general': { variant: 'reminder', icon: 'clock-history', label: 'Reminder' },
    'push.test': { variant: 'info', icon: 'bell', label: null },
    'system.announcement': { variant: 'neutral', icon: 'megaphone', label: null },
};

const ALLOWED_ICONS = new Set([
    ...Object.values(TYPE_ICONS),
    ...Object.values(EVENT_APPEARANCE).map((entry) => entry.icon),
    'bell', 'info-circle', 'check-circle', 'exclamation-triangle', 'x-circle', 'exclamation-octagon',
    'shield-exclamation', 'clipboard-check', 'file-earmark-check', 'wrench', 'clock-history',
    'calendar-event', 'megaphone', 'gear', 'box-seam', 'laptop', 'arrow-return-left', 'archive',
    'clipboard-data', 'shield-check', 'envelope-paper',
]);

const str = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');
const titleOf = (n) => str(n && (n.title ?? n.text));
const messageOf = (n) => str(n && n.message);

/** Validate an icon identifier against the approved allowlist. */
export function safeIcon(name) {
    const icon = str(name).toLowerCase();
    return ALLOWED_ICONS.has(icon) ? icon : 'bell';
}

/** Stable event key base (`request.approved:REQ-1` -> `request.approved`). Legacy seed keys yield ''. */
export function eventKeyName(value) {
    const raw = str(value).toLowerCase();
    if (!raw || raw.startsWith('seed:') || raw.startsWith('demo:')) { return ''; }
    const base = raw.split(':')[0].replace(/[^a-z0-9._-]/g, '');
    return base.length <= 80 ? base : '';
}

function make(variant, icon, label = null, critical = false) {
    const safeVariant = VARIANTS.includes(variant) ? variant : 'neutral';
    return { variant: safeVariant, icon: safeIcon(icon), label: label || null, critical: Boolean(critical) };
}

function resolveEvent(name, type) {
    if (!name) { return null; }
    if (Object.prototype.hasOwnProperty.call(EVENT_APPEARANCE, name)) {
        const e = EVENT_APPEARANCE[name];
        return make(e.variant, e.icon, e.label, e.critical);
    }
    if (/\.(overdue)$/.test(name)) { return make('danger', 'exclamation-octagon', 'Overdue', true); }
    if (/\.(critical|failed|error|urgent)$/.test(name)) { return make('danger', 'exclamation-octagon', /failed|error/.test(name) ? 'Failed' : 'Critical', true); }
    if (/\.(lost|missing)$/.test(name)) { return make('danger', 'shield-exclamation', /lost/.test(name) ? 'Lost' : 'Missing', true); }
    if (/^(maintenance|repair)\./.test(name)) {
        if (/\.(approved|completed|closed|resolved|received)$/.test(name)) {
            return make('success', 'check-circle', /approved/.test(name) ? 'Approved' : 'Completed');
        }
        if (/\.(rejected|declined)$/.test(name)) { return make('danger', 'x-circle', 'Rejected'); }
        if (/\.(cancelled|canceled)$/.test(name)) { return make('neutral', 'x-circle', 'Cancelled'); }
        return make('maintenance', 'wrench', 'Maintenance');
    }
    if (/^(reminder|schedule)\./.test(name)) { return make('reminder', 'clock-history', 'Reminder'); }
    if (/\.(approved)$/.test(name)) { return make('success', 'check-circle', 'Approved'); }
    if (/\.(completed|fulfilled|resolved|received|confirmed|success)$/.test(name)) {
        return make('success', 'check-circle', /resolved/.test(name) ? 'Resolved' : /fulfilled/.test(name) ? 'Completed' : 'Completed');
    }
    if (/\.(rejected|declined)$/.test(name)) { return make('danger', 'x-circle', 'Rejected'); }
    if (/\.(cancelled|canceled)$/.test(name)) { return make('neutral', 'x-circle', 'Cancelled'); }
    if (/\.(expiring|expires)$/.test(name)) { return make('warning', 'shield-exclamation', 'Expiring Soon'); }
    if (/\.low$/.test(name)) { return make('warning', 'box-seam', 'Low Stock'); }
    if (/\.due$/.test(name)) { return make('warning', 'clock-history', 'Due Soon'); }
    if (/\.warning$/.test(name)) { return make('warning', 'exclamation-triangle', 'Warning'); }
    if (/\.(submitted|pending|approval|awaiting|requested|verify|verification)$/.test(name)) { return make('approval', 'clipboard-check', 'Action Required'); }
    if (/^system\./.test(name)) { return make('neutral', type === 'system' ? 'gear' : 'megaphone', null); }
    return null;
}

/** Legacy fallback for old rows with no useful eventKey (for example seeded rows with `seed:NTF-...`). */
function legacySignal(n, type) {
    const hay = (titleOf(n) + ' ' + messageOf(n)).toLowerCase();
    if (!hay) { return null; }
    if (/\b(overdue|past due)\b/.test(hay)) { return make('danger', 'exclamation-octagon', 'Overdue', true); }
    if (/\b(out of stock|shortage|missing|lost|stolen|theft|critical|failed|failure|error)\b/.test(hay)) {
        if (/\b(out of stock|shortage)\b/.test(hay) || (type === 'stock' && /\b(out of stock|shortage)\b/.test(hay))) { return make('danger', 'box-seam', 'Out of Stock', true); }
        if (type === 'stock' && /\b(stock|supply|supplies)\b/.test(hay) && !/\bcritical|failed|failure|error|missing|lost|stolen|theft\b/.test(hay)) { return make('danger', 'box-seam', 'Critical', true); }
        return make('danger', 'exclamation-octagon', 'Critical', true);
    }
    if (/\b(waiting for approval|needs your decision|ready for your approval|waiting to be received|awaiting (?:your )?(?:approval|verification|decision)|pending approval|requires? approval)\b/.test(hay)) {
        return make('approval', 'clipboard-check', 'Action Required');
    }
    if (/\b(rejected|declined)\b/.test(hay)) { return make('danger', 'x-circle', 'Rejected'); }
    if (/\b(approved|completed|resolved|received|checked in|fulfilled|recorded|successfully)\b/.test(hay)) {
        const label = /\bapproved\b/.test(hay) ? 'Approved' : /\bresolved\b/.test(hay) ? 'Resolved' : /\b(completed|received|checked in)\b/.test(hay) ? 'Completed' : null;
        return make('success', 'check-circle', label);
    }
    if (/\b(below (?:its )?minimum|low stock|expiring|expires|approaching|due (?:today|tomorrow|soon|in \d+)|warning|needs attention|damage|deteriorat|on hold|discrepanc|incomplete|outstanding)\b/.test(hay)) {
        if (type === 'stock') { return make('warning', 'box-seam', 'Low Stock'); }
        if (type === 'warranty' || /\b(expiring|expires)\b/.test(hay)) { return make('warning', 'shield-exclamation', 'Expiring Soon'); }
        if (/\bdue (?:today|tomorrow|soon|in \d+)\b/.test(hay)) { return make('warning', 'clock-history', 'Due Soon'); }
        return make('warning', 'exclamation-triangle', 'Warning');
    }
    if (/\b(reminder|upcoming|scheduled|inspection|audit|follow[- ]?up)\b/.test(hay)) { return make('reminder', 'clock-history', 'Reminder'); }
    return null;
}

/**
 * Resolve the semantic presentation for a notification (server or demo shape).
 * Precedence: explicit critical/error -> warning/overdue -> outcome -> pending action -> reminder -> event -> module -> neutral.
 */
export function getNotificationAppearance(notification) {
    const n = notification && typeof notification === 'object' ? notification : {};
    const type = str(n.type).toLowerCase();
    const category = str(n.category).toLowerCase();
    const priority = str(n.priority).toLowerCase();
    const title = titleOf(n);
    const eventName = eventKeyName(n.eventKey ?? n.event_key ?? n.event ?? n.action);
    const eventDef = eventName ? resolveEvent(eventName, type) : null;
    const legacy = eventDef ? null : legacySignal(n, type);
    const signal = eventDef || legacy;

    let result;
    if (category === 'critical' || priority === 'urgent' || (signal && signal.critical)) {
        if (category === 'rejection' || (signal && signal.variant === 'danger' && /rejected|declined/i.test(signal.label || ''))) {
            result = make('danger', 'x-circle', 'Rejected');
        } else if (signal && signal.variant === 'danger') {
            result = make('danger', signal.icon, signal.label || 'Critical', true);
        } else {
            result = make('danger', type === 'stock' ? 'box-seam' : 'exclamation-octagon', 'Critical', true);
        }
    } else if (category === 'warning' || (signal && signal.variant === 'warning')) {
        if (signal && signal.variant === 'warning') {
            result = make('warning', signal.icon, signal.label || 'Warning');
        } else {
            const icon = type === 'stock' ? 'box-seam' : type === 'warranty' ? 'shield-exclamation' : 'exclamation-triangle';
            result = make('warning', icon, 'Warning');
        }
    } else if (category === 'rejection' || (signal && signal.variant === 'danger')) {
        result = make('danger', signal && signal.variant === 'danger' ? signal.icon : 'x-circle', signal && signal.variant === 'danger' ? (signal.label || 'Rejected') : 'Rejected');
    } else if (category === 'success' || (signal && signal.variant === 'success')) {
        result = make('success', signal && signal.variant === 'success' ? signal.icon : 'check-circle', signal && signal.variant === 'success' ? signal.label : 'Completed');
    } else if (category === 'pending' || (signal && signal.variant === 'approval')) {
        result = make('approval', signal && signal.variant === 'approval' ? signal.icon : 'clipboard-check', signal && signal.variant === 'approval' ? (signal.label || 'Action Required') : 'Action Required');
    } else if (signal && signal.variant === 'reminder') {
        result = make('reminder', signal.icon, signal.label || 'Reminder');
    } else if (signal) {
        result = make(signal.variant, signal.icon, signal.label);
    } else if (category === 'system') {
        result = make('neutral', TYPE_ICONS[type] || 'gear', null);
    } else if (CATEGORY_VARIANTS[category]) {
        const variant = CATEGORY_VARIANTS[category];
        const icon = variant === 'success' ? (TYPE_ICONS[type] || 'check-circle') : variant === 'approval' ? 'clipboard-check' : (TYPE_ICONS[type] || (variant === 'info' ? 'info-circle' : 'bell'));
        result = make(variant, icon, variant === 'approval' ? 'Action Required' : null);
    } else if (TYPE_VARIANTS[type]) {
        const variant = TYPE_VARIANTS[type];
        result = make(variant, TYPE_ICONS[type] || (variant === 'maintenance' ? 'wrench' : 'bell'), variant === 'maintenance' ? 'Maintenance' : variant === 'warning' ? 'Warning' : null);
    } else if (TYPE_ICONS[type]) {
        result = make('info', TYPE_ICONS[type], null);
    } else {
        result = make('neutral', 'bell', null);
    }

    // Avoid a redundant status pill when the title already communicates the same label.
    const label = result.label && title && title.toLowerCase().includes(result.label.toLowerCase()) ? null : result.label;
    const variant = VARIANTS.includes(result.variant) ? result.variant : 'neutral';
    return {
        variant,
        icon: safeIcon(result.icon),
        iconClass: 'notif-icon--' + variant,
        label,
        labelClass: label ? 'notif-label--' + variant : '',
        ariaLabel: (label || VARIANT_NAMES[variant] || 'Notification') + ' notification',
    };
}
