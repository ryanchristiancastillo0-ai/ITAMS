/* Per-user preferences and organization settings. */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { requireCap } from './access.js';
import { TYPES } from './notificationService.js';

/** Notification categories each role can receive (so the settings page only lists what matters to that person). */
const RELEVANT = { admin: ['retirement', 'count', 'clearance', 'stock'], it_staff: ['request', 'return', 'incident', 'stock', 'assignment', 'clearance'], employee: ['request', 'assignment', 'return', 'incident', 'clearance'] };

export async function myPreferences() {
    const s = getState(), a = getActor();
    const muted = ((s.settings.prefs || {})[a.id] || {}).muted || [];
    return { categories: (RELEVANT[a.roleId] || []).map((t) => ({ key: t, label: TYPES[t], on: !muted.includes(t) })) };
}

export async function setNotificationCategory(key, on) {
    requireCap('settings.own');
    return transact((d) => {
        const a = getActor();
        if (!TYPES[key]) { throw new Error('Unknown category.'); }
        d.settings.prefs = d.settings.prefs || {};
        const cur = new Set((d.settings.prefs[a.id] || {}).muted || []);
        if (on) { cur.delete(key); } else { cur.add(key); }
        d.settings.prefs[a.id] = { muted: [...cur] };
        audit(d, { action: 'Notification preference changed', module: 'Settings', record: a.id, after: { category: key, on } });
    });
}

export async function getOrgSettings() { requireCap('settings.system'); return { ...getState().settings.org }; }

export async function saveOrgSettings(v) {
    requireCap('settings.system');
    return transact((d) => {
        const errs = {};
        const name = String(v.name || '').trim();
        const warr = Number(v.warrantyAlertDays), loan = Number(v.defaultLoanDays);
        if (name.length < 2) { errs.name = 'Enter the organization name.'; }
        if (!Number.isInteger(warr) || warr < 7 || warr > 365) { errs.warrantyAlertDays = 'Use a whole number from 7 to 365.'; }
        if (!Number.isInteger(loan) || loan < 1 || loan > 365) { errs.defaultLoanDays = 'Use a whole number from 1 to 365.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const before = { ...d.settings.org };
        d.settings.org = { name, warrantyAlertDays: warr, defaultLoanDays: loan };
        audit(d, { action: 'Organization settings changed', module: 'Settings', record: 'organization', before, after: d.settings.org });
    });
}
