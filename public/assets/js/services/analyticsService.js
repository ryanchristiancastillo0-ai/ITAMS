import { api, csrfToken } from './api.js';

function qs(params = {}) {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
        if (v === undefined || v === null || v === '') continue;
        s.set(k, String(v));
    }
    const str = s.toString();
    return str ? '?' + str : '';
}

export const getAnalyticsOptions = () => api.get('/analytics/options');
export const getAnalyticsOverview = (params) => api.get('/analytics/overview' + qs(params));
export const getAnalyticsInventory = (params) => api.get('/analytics/inventory' + qs(params));
export const getAnalyticsDemand = (params) => api.get('/analytics/demand' + qs(params));
export const getAnalyticsMaintenance = (params) => api.get('/analytics/maintenance' + qs(params));
export const getAnalyticsReorder = (params) => api.get('/analytics/reorder' + qs(params));
export const getAnalyticsInsights = (params) => api.get('/analytics/insights' + qs(params));
export const getAnalyticsFinancial = (params) => api.get('/analytics/financial' + qs(params));

/**
 * Download a server-calculated analytics export (CSV or genuine .xlsx).
 * The request is a CSRF-protected POST; the server recalculates the dataset from the same filters,
 * so the browser never assembles or trusts numbers from the rendered page.
 * Resolves with the downloaded file name.
 */
export async function downloadAnalyticsExport(payload = {}) {
    const res = await fetch('/api/analytics/export', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            Accept: 'application/json, text/csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrfToken(),
        },
        body: JSON.stringify(payload),
    });

    if (res.status === 401) {
        window.location.assign('/login');
        throw new Error('Please sign in to export analytics.');
    }

    if (!res.ok) {
        let message = 'The export could not be generated. Please try again.';
        try {
            const data = await res.json();
            const fields = data && typeof data.fields === 'object' && data.fields ? Object.values(data.fields).filter(Boolean) : [];
            message = fields.length ? String(fields[0]) : String((data && data.error) || message);
        } catch (e) { /* non-JSON error body */ }
        throw new Error(message);
    }

    const blob = await res.blob();
    const fallback = `itams-analytics-${String(payload.dataset || 'export').replace(/[^a-z0-9-]/gi, '-')}.${payload.format === 'xlsx' ? 'xlsx' : 'csv'}`;
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const filename = (match && match[1] ? match[1] : fallback).replace(/[\\/:*?"<>|]/g, '-');

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.append(a);
    try { a.click(); } finally {
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
    return filename;
}