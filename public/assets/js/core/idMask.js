/* Confidential record references: a deterministic, one-way short hash for URLs and links.
 * Sequential IDs (EMP-…, USR-…, REQ-…, CLR-…, AST-…) reveal head-count and identity when shared
 * in screenshots, exports or links. maskId() turns one into a stable, non-reversible code
 * (e.g. "P-8f3a2c") that any page can recompute, so hashed links still resolve: the target page
 * matches the code against the records it loads and continues with the real ID internally.
 * The salt stays "itams-person-v1" so existing masked links keep working for every record type. */

const SALT = 'itams-person-v1';

/** Deterministic FNV-1a digest -> "P-" + 6 hex chars. Same input, same code, always. */
export function maskId(id) {
    const s = SALT + ':' + String(id ?? '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return 'P-' + h.toString(16).padStart(8, '0').slice(0, 6);
}

/** True when the value looks like a masked reference (used to resolve hashed URLs). */
export const isMaskedId = (v) => /^P-[0-9a-f]{6}$/.test(String(v || ''));

/** Portal-relative detail URL carrying the masked reference: maskedHref('/requests', 'REQ-000001'). */
export function maskedHref(base, id) {
    const root = String(base || '').replace(/\/+$/, '');
    return root + '/' + encodeURIComponent(maskId(id));
}

/** Link href for an employee that carries the masked reference instead of the raw ID. */
export const employeeHref = (id) => maskedHref('/organization/employees', id);

/** Find a record by raw or masked reference. Returns null when a masked code matches nothing. */
export function resolveRecord(items, ref, key = 'id') {
    const list = Array.isArray(items) ? items : [];
    if (!isMaskedId(ref)) { return list.find((x) => x && String(x[key]) === String(ref)) || null; }
    return list.find((x) => x && maskId(x[key]) === ref) || null;
}

/** Raw ID for a route reference (raw IDs pass through unchanged; unknown masked codes return null). */
export function resolveId(items, ref, key = 'id') {
    if (!isMaskedId(ref)) { return ref; }
    const hit = resolveRecord(items, ref, key);
    return hit ? hit[key] : null;
}

/** Rewrite a legacy raw-ID URL to the canonical masked URL, preserving query string and #section hash. */
export function canonicalizeUrlId(rawId) {
    if (!rawId || typeof window === 'undefined' || !window.history || !window.location) { return; }
    const loc = window.location;
    const masked = encodeURIComponent(maskId(rawId));
    const path = loc.pathname.replace(/\/[^/]+\/?$/, '/' + masked);
    if (path !== loc.pathname) {
        try { window.history.replaceState(window.history.state, '', path + loc.search + loc.hash); } catch (e) { /* ignore */ }
    }
}

const SHARED = '(?:\\/(?:admin|it-staff))?';
const MASK_PATH_RULES = [
    [new RegExp('^(' + SHARED + '\\/inventory\\/(?:receiving|count|assets|supplies))\\/([^/?#]+)(.*)$'), ['new']],
    [new RegExp('^(' + SHARED + '\\/(?:requests|assignments|issuance|transfers|returns|maintenance\\/(?:incidents|repairs|retirement)|organization\\/(?:employees|clearance)))\\/([^/?#]+)(.*)$'), []],
    [/^(\/(?:employee\/)?my-requests)\/([^/?#]+)(.*)$/, ['create']],
];

/**
 * Mask the record ID inside any known detail URL/path (raw strings pass through unchanged).
 * Used for stored notification paths and links that predate masking.
 */
export function maskRecordUrl(url) {
    const s = String(url ?? '');
    for (const [re, skip] of MASK_PATH_RULES) {
        const m = s.match(re);
        if (!m) { continue; }
        const [, base, raw, rest] = m;
        if (skip.includes(raw) || isMaskedId(raw)) { return s; }
        return base + '/' + maskId(raw) + rest;
    }
    return s;
}

/** Mask the record IDs in record-backed hrefs while leaving list/filter links untouched. */
export function maskHref(url) {
    return maskRecordUrl(url);
}
