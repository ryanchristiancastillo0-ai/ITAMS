/*
 * Incidents (DB-backed). The server owns validation, status rules and audit trail.
 */
import { api } from './api.js';

export const TYPES = ['Fault', 'Damage', 'Software issue', 'Performance', 'Accessory missing', 'Loss', 'Theft', 'Other'];
export const SEVERITIES = ['Critical', 'High', 'Medium', 'Low'];
export const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];

export async function listIncidents() { return api.get('/incidents'); }
export async function incidentFacets() { return api.get('/incidents/facets'); }
export async function incidentSummary() { return api.get('/incidents/summary'); }
export async function incidentFormData() { return api.get('/incidents/form'); }

export async function getIncident(id) {
    try {
        const d = await api.get('/incidents/' + encodeURIComponent(id));
        // Ensure shape expected by incident-details page.
        d.incident = d.incident || {};
        d.row = d.row || {};
        d.asset = d.asset || {};
        d.incident.events = Array.isArray(d.incident.events) ? d.incident.events : buildEvents(d);
        if (d.asset.warrantyEnd === undefined) { d.asset.warrantyEnd = ''; }
        if (d.row.tag && !d.asset.id) { d.asset.id = d.row.tag; }
        return d;
    } catch (e) {
        return null;
    }
}

function buildEvents(d) {
    const row = d.row || {};
    const inc = d.incident || {};
    const events = [];
    if (row.reportedAt) {
        events.push({ at: row.reportedAt, who: row.reporter || 'System', text: 'Reported', note: row.description || '' });
    }
    if (row.assignee && row.status !== 'Open') {
        events.push({ at: row.reportedAt, who: 'System', text: 'In Progress', note: 'Assigned to ' + row.assignee });
    }
    if (row.resolvedAt) {
        events.push({ at: row.resolvedAt, who: 'System', text: row.status === 'Closed' ? 'Closed' : 'Resolved', note: inc.resolution || row.resolution || '' });
    }
    return events;
}

export async function createIncident(v) {
    return (await api.post('/incidents', {
        assetId: v.assetId,
        type: v.type,
        severity: v.severity,
        reportedBy: v.reportedBy,
        description: v.description,
    })).id;
}

export async function startIncident(id, techId) {
    await api.patch('/incidents/' + encodeURIComponent(id) + '/start', { techId });
}

export async function resolveIncident(id, resolution) {
    await api.patch('/incidents/' + encodeURIComponent(id) + '/resolve', { resolution });
}

export async function closeIncident(id, note) {
    await api.patch('/incidents/' + encodeURIComponent(id) + '/close', { note });
}

export async function declareLost(id, note) {
    // Kept as explicit API call; backend may not support this action yet.
    await api.patch('/incidents/' + encodeURIComponent(id) + '/declare-lost', { note });
}
