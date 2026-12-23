/*
 * Portal-aware URLs. Pages are written with portal-relative paths ("/inventory/assets"); the signed-in role's portal prefix
 * ("/admin", "/it-staff", "/employee") is added here, so one page implementation serves every portal that may use it.
 * Server-side, the old role-less URLs also redirect to the right portal, so a missed link still works.
 */
let prefix = '';
const ROOTS = ['/admin', '/it-staff', '/employee', '/assets', '/login', '/logout', '/forgot-password', '/reset-password'];

export function initPortal(p) { prefix = p || ''; }
export const portalPrefix = () => prefix;

export function portalHref(path) {
    if (!prefix || typeof path !== 'string' || path[0] !== '/' || path[1] === '/') { return path; }
    if (ROOTS.some((r) => path === r || path.startsWith(r + '/') || path.startsWith(r + '?') || path.startsWith(r + '#'))) { return path; }
    return '/' + prefix + path;
}

/** Navigate to a portal-relative path. */
export const go = (path) => { location.href = portalHref(path); };

/** Prefix every in-app link now and whenever the page adds or changes one. */
export function watchLinks(root = document.body) {
    const fix = (a) => { const raw = a.getAttribute('href'); const next = portalHref(raw); if (next !== raw) { a.setAttribute('href', next); } };
    const scan = (node) => {
        if (node.nodeType !== 1) { return; }
        if (node.matches('a[href^="/"]')) { fix(node); }
        node.querySelectorAll('a[href^="/"]').forEach(fix);
    };
    scan(root);
    new MutationObserver((list) => list.forEach((m) => {
        if (m.type === 'attributes') { if (m.target.matches('a[href^="/"]')) { fix(m.target); } return; }
        m.addedNodes.forEach(scan);
    })).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
}
