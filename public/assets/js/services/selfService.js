/*
 * Employee self-service. Every function reads or writes only the signed-in employee's own records
 * (ownership is checked here, not just in the page). Staff-only details (internal notes, costs, other people) are never returned.
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { requireCap } from './access.js';
import { openLock, assetLabel } from './txCommon.js';
import { pushNotice } from './notificationService.js';
import { listMyRequests } from './requestService.js';
import { maskedHref } from '../core/idMask.js';

const me = () => { const a = getActor(); if (!a) { throw new Error('Not signed in.'); } return a; };
const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
const prodOf = (s, asset) => s.products.find((p) => p.id === asset.productId);

function asgRow(s, a) {
    const asset = s.assets.find((x) => x.id === a.assetId), p = prodOf(s, asset), cat = s.categories.find((c) => c.id === p.categoryId);
    const ret = s.returns.find((r) => r.assignmentId === a.id && r.status === 'Pending');
    const open = s.incidents.filter((i) => i.assetId === asset.id && ['Open', 'In Progress'].includes(i.status)).length;
    const left = a.expectedReturn ? days(s.today, a.expectedReturn) : null;
    return {
        id: a.id, tag: asset.id, productId: p.id, name: p.name, brand: p.brand, model: p.modelNumber || '', category: cat ? cat.name : '', serial: asset.serial, specs: p.specs || {}, kind: a.kind === 'loan' ? 'Loan' : 'Permanent',
        startDate: a.startDate, endDate: a.endDate || '', expectedReturn: a.expectedReturn || '', daysLeft: left, overdue: a.status === 'active' && left !== null && left < 0, condition: asset.condition || '', acknowledged: Boolean(a.acknowledged), acknowledgedAt: a.acknowledgedAt || '',
        disputed: Boolean(a.dispute && !a.acknowledged), disputeNote: a.dispute ? a.dispute.note : '', active: a.status === 'active', returnId: ret ? ret.id : '', openIssues: open, locked: openLock(s, asset.id), endReason: a.endReason || '',
    };
}

/** Equipment personally assigned to the signed-in employee (shared department items are not personal accountability). */
export async function myAssets() {
    const s = getState(), a = me();
    const mine = s.assignments.filter((x) => x.holderType === 'employee' && x.holderId === a.id).map((x) => asgRow(s, x));
    return { active: mine.filter((x) => x.active).sort((p, q) => p.startDate.localeCompare(q.startDate)), history: mine.filter((x) => !x.active).sort((p, q) => q.endDate.localeCompare(p.endDate)) };
}

export async function myAsset(assignmentId) {
    const s = getState(), a = me();
    const x = s.assignments.find((y) => y.id === assignmentId && y.holderType === 'employee' && y.holderId === a.id);
    return x ? asgRow(s, x) : null;
}

export async function myReturns() {
    const s = getState(), a = me();
    return s.returns.filter((r) => r.holderType === 'employee' && r.holderId === a.id).map((r) => {
        const asset = s.assets.find((x) => x.id === r.assetId);
        return { id: r.id, tag: asset.id, equipment: prodOf(s, asset).name, reason: r.reason, preferredDate: r.preferredDate || '', requestedAt: r.requestedAt, status: r.status, source: r.source, notes: r.notes || '', receivedAt: r.receivedAt || '',
            events: (r.events || []).map((e) => ({ date: e.date, status: e.status })) };
    }).sort((x, y) => (y.requestedAt + y.id).localeCompare(x.requestedAt + x.id));
}

/** Returnable equipment: personal, active, with no open return. */
export async function returnableAssets() {
    const s = getState();
    return (await myAssets()).active.filter((x) => !x.returnId).map((x) => ({ ...x, blocked: x.locked }));
}

const ISSUE_TYPES = { 'Equipment malfunction': 'Fault', 'Physical damage': 'Damage', 'Missing accessory': 'Accessory missing', 'Lost equipment': 'Loss', 'Stolen equipment': 'Theft', 'Other equipment concern': 'Other' };
const URGENCY = { Low: 'Low', Normal: 'Medium', Urgent: 'High', Critical: 'Critical' };
export const ISSUE_CATEGORIES = Object.keys(ISSUE_TYPES);
export const URGENCIES = Object.keys(URGENCY);
export const issueType = (c) => ISSUE_TYPES[c];
export const issueSeverity = (u) => URGENCY[u];

/** The signed-in employee's reported issues. Internal investigation notes are never included. */
export async function myIssues() {
    const s = getState(), a = me();
    return s.incidents.filter((i) => i.reportedBy === a.id).map((i) => {
        const asset = s.assets.find((x) => x.id === i.assetId), done = ['Resolved', 'Closed'].includes(i.status);
        return { id: i.id, tag: asset.id, equipment: prodOf(s, asset).name, type: i.type, severity: i.severity, description: i.description, reportedAt: i.reportedAt, status: i.status,
            support: i.status === 'Open' ? 'Waiting for IT to pick this up' : i.status === 'In Progress' ? 'IT is working on it' : 'Finished', resolution: done ? i.resolution || '' : '', resolvedAt: i.resolvedAt || '' };
    }).sort((x, y) => (y.reportedAt + y.id).localeCompare(x.reportedAt + x.id));
}

/** Own personal assets only, for the issue form. */
export async function reportableAssets() { return (await myAssets()).active; }

export async function myClearance() {
    const s = getState(), a = me();
    const list = s.clearances.filter((c) => c.employeeId === a.id).sort((x, y) => y.lastDay.localeCompare(x.lastDay));
    const c = list.find((x) => ['Pending', 'In Progress'].includes(x.status)) || list[0];
    if (!c) { return { status: 'No Active Clearance', clearance: null }; }
    const held = (await myAssets()).active;
    const shared = s.assignments.filter((x) => x.status === 'active' && x.holderType === 'department' && x.contactId === a.id).length;
    const issues = s.incidents.filter((i) => i.reportedBy === a.id && ['Open', 'In Progress'].includes(i.status)).length;
    const items = c.items.map((it) => ({ key: it.key, label: it.label, done: it.auto ? held.length === 0 : it.status === 'Done', auto: Boolean(it.auto) }));
    const done = items.filter((i) => i.done).length;
    let status = c.status === 'Cleared' ? 'Cleared' : c.status === 'Cancelled' ? 'No Active Clearance' : c.status === 'Pending' ? 'Pending' : 'In Progress';
    if (c.status === 'In Progress') { status = held.length || shared ? 'Blocked' : done === items.length ? 'Ready for Approval' : 'In Progress'; }
    return { status, clearance: { id: c.id, reason: c.reason, lastDay: c.lastDay, startedAt: c.startedAt, completedAt: c.completedAt || '' }, items, done, total: items.length, percent: Math.round((done / items.length) * 100),
        equipment: held.map((x) => ({ assignmentId: x.id, tag: x.tag, name: x.name, returnId: x.returnId })), sharedContact: shared, openIssues: issues, daysLeft: days(s.today, c.lastDay) };
}

export async function myProfile() {
    const s = getState(), a = me();
    const e = s.employees.find((x) => x.id === a.id);
    if (!e) { return null; }
    const dept = s.departments.find((d) => d.id === e.departmentId), u = (s.users || []).find((x) => x.employeeId === e.id);
    return { id: e.id, name: e.name, email: e.email, position: e.position, department: dept ? dept.name : '—', hireDate: e.hireDate, phone: e.phone || '', status: e.status === 'active' ? 'Active' : 'Inactive', roleLabel: a.role,
        assigned: s.assignments.filter((x) => x.status === 'active' && x.holderType === 'employee' && x.holderId === e.id).length, account: u ? u.status : '', lastLogin: u ? u.lastLogin : '' };
}

export async function updateMyProfile(v) {
    requireCap('profile.manage.own');
    return transact((d) => {
        const a = me(), e = d.employees.find((x) => x.id === a.id);
        if (!e) { throw new Error('Employee record not found.'); }
        const isAdmin = a.roleId === 'admin';

        const phone = String(v.phone ?? e.phone ?? '').trim();
        const errs = {};
        if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) { errs.phone = 'Enter a valid phone number.'; }

        const next = { name: e.name, email: e.email, phone };
        if (isAdmin) {
            const name = String(v.name ?? e.name ?? '').trim();
            const email = String(v.email ?? e.email ?? '').trim().toLowerCase();
            if (name.length < 2 || name.length > 120) { errs.name = 'Enter a full name (2-120 characters).'; }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150) { errs.email = 'Enter a valid email address.'; }
            const emailTaken = (d.employees || []).some((x) => x.id !== e.id && String(x.email || '').trim().toLowerCase() === email)
                || (d.users || []).some((x) => x.employeeId !== e.id && String(x.email || '').trim().toLowerCase() === email);
            if (!errs.email && emailTaken) { errs.email = 'This email address is already in use.'; }
            next.name = name;
            next.email = email;
        }

        if (Object.keys(errs).length) { throw new FormError(errs); }

        const before = { name: e.name, email: e.email, phone: e.phone || '' };
        e.name = next.name;
        e.email = next.email;
        e.phone = next.phone;
        if (isAdmin) {
            const u = (d.users || []).find((x) => x.employeeId === e.id);
            if (u) { u.email = next.email; }
            if (a.id === e.id) { a.name = next.name; a.email = next.email; }
        }
        audit(d, { action: 'Profile updated', module: 'Profile', record: e.id + ' - ' + e.name, before, after: { name: e.name, email: e.email, phone: e.phone } });
    });
}

/** Everything the employee dashboard needs, computed from the shared records. */
export async function myDashboard() {
    const s = getState(), a = me();
    const assets = await myAssets(), reqs = await listMyRequests(), rets = await myReturns(), issues = await myIssues(), clr = await myClearance();
    const tasks = [];
    assets.active.filter((x) => !x.acknowledged && !x.disputed).forEach((x) => tasks.push({ tone: 'warning', text: 'Acknowledge receipt of ' + x.name + ' (' + x.tag + ')', href: '/employee/my-assets' }));
    assets.active.filter((x) => x.overdue).forEach((x) => tasks.push({ tone: 'danger', text: x.name + ' was due back on ' + x.expectedReturn, href: '/employee/return-requests' }));
    assets.active.filter((x) => x.daysLeft !== null && x.daysLeft >= 0 && x.daysLeft <= 14).forEach((x) => tasks.push({ tone: 'warning', text: x.name + ' is due back in ' + x.daysLeft + ' day' + (x.daysLeft === 1 ? '' : 's'), href: '/employee/return-requests' }));
    reqs.filter((r) => ['Approved', 'Waiting for Stock'].includes(r.status)).forEach((r) => tasks.push({ tone: 'info', text: r.id + ' is ' + r.status.toLowerCase() + '. IT will contact you.', href: maskedHref('/employee/my-requests', r.id) }));
    issues.filter((i) => ['Open', 'In Progress'].includes(i.status)).forEach((i) => tasks.push({ tone: 'info', text: i.id + ' (' + i.type.toLowerCase() + ') is ' + i.status.toLowerCase(), href: '/employee/report-issue' }));
    if (clr.clearance && ['Pending', 'In Progress', 'Blocked', 'Ready for Approval'].includes(clr.status)) { tasks.push({ tone: 'danger', text: 'IT clearance ' + clr.clearance.id + ': ' + clr.status.toLowerCase(), href: '/employee/my-clearance' }); }
    const activity = [];
    reqs.forEach((r) => (getState().requests.find((x) => x.id === r.id).events || []).forEach((e) => activity.push({ date: e.date, text: r.id + ' · ' + e.status, href: maskedHref('/employee/my-requests', r.id) })));
    rets.forEach((r) => r.events.forEach((e) => activity.push({ date: e.date, text: r.id + ' return · ' + e.status, href: '/employee/return-requests' })));
    issues.forEach((i) => activity.push({ date: i.reportedAt, text: i.id + ' issue · ' + i.status, href: '/employee/report-issue' }));
    assets.active.forEach((x) => activity.push({ date: x.startDate, text: x.name + ' received', href: '/employee/my-assets' }));
    activity.sort((p, q) => q.date.localeCompare(p.date));
    return {
        name: a.name, department: (await myProfile()).department, id: a.id, assets: assets.active, today: s.today,
        counts: { assigned: assets.active.length, pending: reqs.filter((r) => r.status === 'Pending').length, upcoming: assets.active.filter((x) => x.daysLeft !== null && x.daysLeft <= 14).length + rets.filter((r) => r.status === 'Pending').length, issues: issues.filter((i) => ['Open', 'In Progress'].includes(i.status)).length },
        tasks, activity: activity.slice(0, 6), requests: reqs.slice(0, 4),
    };
}
