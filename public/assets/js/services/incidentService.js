/*
 * Incidents: faults, damage, software problems and losses reported against an asset.
 * Open -> In Progress (a technician takes it) -> Resolved / Closed. A repair can be opened from an incident (see repairService).
 */
import { getState, getActor, transact, audit } from './store.js';
import { FormError } from '../core/form.js';
import { nextRef, holderName, openLock, assetLabel, event } from './txCommon.js';
import { requireCap } from './access.js';
import { pushNotice } from './notificationService.js';
import { resolveRecord, maskedHref } from '../core/idMask.js';

export const TYPES = ['Fault', 'Damage', 'Software issue', 'Performance', 'Accessory missing', 'Loss', 'Theft', 'Other'];
export const SEVERITIES = ['Critical', 'High', 'Medium', 'Low'];
export const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];
const isOpen = (st) => st === 'Open' || st === 'In Progress';
const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

function join(s, i) {
    const asset = s.assets.find((x) => x.id === i.assetId), p = s.products.find((x) => x.id === asset.productId);
    return {
        id: i.id, tag: asset.id, equipment: p.name, serial: asset.serial, type: i.type, severity: i.severity, description: i.description, status: i.status, reporter: holderName(s, 'employee', i.reportedBy),
        reportedAt: i.reportedAt, resolvedAt: i.resolvedAt || '', assignee: i.assignedTo ? holderName(s, 'employee', i.assignedTo) : '', repairId: i.repairId || '', open: isOpen(i.status),
        ageDays: isOpen(i.status) ? days(i.reportedAt, s.today) : 0, urgent: isOpen(i.status) && (i.severity === 'Critical' || i.severity === 'High'),
    };
}

export async function listIncidents() { const s = getState(); return s.incidents.map((i) => join(s, i)); }
export async function incidentFacets() { return { types: TYPES, severities: SEVERITIES, statuses: STATUSES }; }
export async function incidentSummary() {
    const s = getState();
    const rows = s.incidents.map((i) => join(s, i));
    return {
        open: rows.filter((r) => r.status === 'Open').length, progress: rows.filter((r) => r.status === 'In Progress').length, urgent: rows.filter((r) => r.urgent).length,
        resolved30: rows.filter((r) => r.status === 'Resolved' && r.resolvedAt && days(r.resolvedAt, s.today) <= 30).length,
    };
}

export async function incidentFormData() {
    const s = getState();
    const it = s.departments.find((d) => d.name === 'Information Technology');
    return {
        today: s.today,
        assets: s.assets.filter((a) => a.status !== 'Retired' && !a.archivedAt).map((a) => ({ id: a.id, label: a.id + ' · ' + s.products.find((p) => p.id === a.productId).name + ' · ' + a.status })).sort((x, y) => x.id.localeCompare(y.id)),
        employees: s.employees.filter((e) => e.status === 'active').map((e) => ({ id: e.id, name: e.name })),
        technicians: s.employees.filter((e) => e.status === 'active' && it && e.departmentId === it.id).map((e) => ({ id: e.id, name: e.name })),
    };
}

export async function getIncident(id) {
    const s = getState();
    const i = resolveRecord(s.incidents, id);
    if (!i) { return null; }
    const asset = s.assets.find((x) => x.id === i.assetId), p = s.products.find((x) => x.id === asset.productId);
    const asg = s.assignments.find((x) => x.assetId === asset.id && x.status === 'active');
    const repair = i.repairId ? s.repairs.find((r) => r.id === i.repairId) : null;
    const it = s.departments.find((d) => d.name === 'Information Technology');
    return {
        row: join(s, i), incident: i, asset, product: p, holder: asg ? holderName(s, asg.holderType, asg.holderId) : '', repair, lock: openLock(s, asset.id),
        location: asset.locationId ? s.locations.find((l) => l.id === asset.locationId).name : 'Unknown', technicians: s.employees.filter((e) => e.status === 'active' && it && e.departmentId === it.id).map((e) => ({ id: e.id, name: e.name })), today: s.today,
    };
}

export async function createIncident(v) {
    const me = getActor();
    const byEmployee = Boolean(me && me.roleId === 'employee');
    if (byEmployee) { requireCap('incidents.report.own'); v = { ...v, reportedBy: me.id }; } else { requireCap('incidents.manage'); }
    return transact((d) => {
        const errs = {};
        const asset = d.assets.find((x) => x.id === v.assetId);
        if (!asset) { errs.assetId = 'Choose an asset.'; } else if (asset.status === 'Retired') { errs.assetId = asset.id + ' is retired.'; }
        else if (byEmployee && !d.assignments.some((a) => a.status === 'active' && a.assetId === asset.id && a.holderType === 'employee' && a.holderId === me.id)) { errs.assetId = 'You can only report issues for equipment assigned to you.'; }
        if (!TYPES.includes(v.type)) { errs.type = 'Choose the type of problem.'; }
        if (!SEVERITIES.includes(v.severity)) { errs.severity = 'Choose how severe it is.'; }
        if (!d.employees.some((e) => e.id === v.reportedBy && e.status === 'active')) { errs.reportedBy = 'Choose who reported it.'; }
        if (!String(v.description || '').trim()) { errs.description = 'Describe what happened.'; }
        if (Object.keys(errs).length) { throw new FormError(errs); }
        const actor = getActor();
        const id = nextRef(d.incidents, 'INC-');
        d.incidents.push({ id, assetId: asset.id, reportedBy: v.reportedBy, reportedAt: d.today, type: v.type, severity: v.severity, description: v.description.trim(), status: 'Open', assignedTo: null, resolution: '', resolvedAt: null, repairId: null,
            events: [event(d.today, 'Reported', holderName(d, 'employee', v.reportedBy), v.description.trim())] });
        audit(d, { action: 'Incident reported', module: 'Incidents', record: id + ' · ' + assetLabel(d, asset.id), after: { type: v.type, severity: v.severity, loggedBy: actor ? actor.name : '' } });
        const critical = ['Loss', 'Theft'].includes(v.type) || v.severity === 'Critical';
        pushNotice(d, { toRole: 'it_staff', type: 'incident', category: critical ? 'critical' : 'warning', priority: critical ? 'high' : 'normal', eventKey: 'incident.reported:' + id, referenceType: 'incident', referenceId: id, text: id + ' was reported: ' + v.type.toLowerCase() + ' on ' + assetLabel(d, asset.id), path: maskedHref('/maintenance/incidents', id) });
        return id;
    });
}

function active(d, id) {
    const i = d.incidents.find((x) => x.id === id);
    if (!i) { throw new Error('Incident not found.'); }
    if (!isOpen(i.status)) { throw new Error(i.id + ' is already ' + i.status.toLowerCase() + '.'); }
    return i;
}
const who = () => { const a = getActor(); return a ? a.name : 'System'; };

/** A technician takes the incident. */
export async function startIncident(id, techId) {
    requireCap('incidents.manage');
    return transact((d) => {
        const i = active(d, id);
        if (!d.employees.some((e) => e.id === techId && e.status === 'active')) { throw new FormError({ techId: 'Choose a technician.' }); }
        i.assignedTo = techId; i.status = 'In Progress';
        i.events.push(event(d.today, 'In Progress', who(), 'Assigned to ' + holderName(d, 'employee', techId)));
        audit(d, { action: 'Incident assigned', module: 'Incidents', record: i.id + ' · ' + assetLabel(d, i.assetId), after: { assignedTo: holderName(d, 'employee', techId) } });
    });
}

export async function resolveIncident(id, resolution) {
    requireCap('incidents.manage');
    return transact((d) => {
        const i = active(d, id);
        const rep = i.repairId ? d.repairs.find((r) => r.id === i.repairId) : null;
        if (rep && ['Requested', 'In Progress', 'Awaiting Parts'].includes(rep.status)) { throw new Error('Repair ' + rep.id + ' is still open. Complete the repair to resolve this incident.'); }
        if (!String(resolution || '').trim()) { throw new FormError({ note: 'Describe how it was resolved.' }); }
        i.status = 'Resolved'; i.resolution = resolution.trim(); i.resolvedAt = d.today;
        i.events.push(event(d.today, 'Resolved', who(), resolution.trim()));
        pushNotice(d, { toId: i.reportedBy, type: 'incident', category: 'success', priority: 'normal', eventKey: 'incident.resolved:' + i.id, referenceType: 'incident', referenceId: i.id, text: i.id + ' was resolved. Open it to see the outcome.', path: maskedHref('/maintenance/incidents', i.id), employeePath: '/report-issue' });
        audit(d, { action: 'Incident resolved', module: 'Incidents', record: i.id + ' · ' + assetLabel(d, i.assetId), after: { resolution: i.resolution } });
    });
}

/** Close without action (duplicate, reported in error, or no fault found). */
export async function closeIncident(id, note) {
    requireCap('incidents.manage');
    return transact((d) => {
        const i = active(d, id);
        if (i.repairId && d.repairs.some((r) => r.id === i.repairId && ['Requested', 'In Progress', 'Awaiting Parts'].includes(r.status))) { throw new Error('Repair ' + i.repairId + ' is still open. Cancel or complete it first.'); }
        if (!String(note || '').trim()) { throw new FormError({ note: 'Please give a reason.' }); }
        i.status = 'Closed'; i.resolution = note.trim(); i.resolvedAt = d.today;
        i.events.push(event(d.today, 'Closed', who(), note.trim()));
        audit(d, { action: 'Incident closed', module: 'Incidents', record: i.id + ' · ' + assetLabel(d, i.assetId), after: { reason: note.trim() } });
    });
}

/** A loss or theft that is confirmed: the asset becomes Lost and its holder's assignment ends. */
export async function declareLost(id, note) {
    requireCap('incidents.manage');
    return transact((d) => {
        const i = active(d, id);
        if (i.type !== 'Loss' && i.type !== 'Theft') { throw new Error('Only a loss or theft report can declare equipment lost.'); }
        const asset = d.assets.find((x) => x.id === i.assetId);
        if (asset.status === 'Lost') { throw new Error(asset.id + ' is already recorded as lost.'); }
        const lock = openLock(d, asset.id);
        if (lock) { throw new Error(lock + ' Close it first.'); }
        if (!String(note || '').trim()) { throw new FormError({ note: 'Please describe the search or police report.' }); }
        const asg = d.assignments.find((x) => x.assetId === asset.id && x.status === 'active');
        if (asg) { asg.status = 'closed'; asg.endDate = d.today; asg.endReason = 'Lost'; }
        const before = asset.status;
        asset.status = 'Lost'; asset.locationId = null;
        i.status = 'Resolved'; i.resolution = 'Declared lost: ' + note.trim(); i.resolvedAt = d.today;
        i.events.push(event(d.today, 'Resolved', who(), 'Declared lost: ' + note.trim()));
        audit(d, { action: 'Equipment declared lost', module: 'Incidents', record: i.id + ' · ' + assetLabel(d, asset.id), before: { status: before }, after: { status: 'Lost' } });
    });
}
