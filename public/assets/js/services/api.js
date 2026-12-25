/*
 * REST client for /api. One place that knows about fetch, the CSRF header and how errors look, so services stay one-liners.
 *  - 2xx          -> resolves with the response 'data'
 *  - 422 + fields -> throws FormError (the form shows each message next to its field)
 *  - 401          -> the session ended: go to the sign-in page
 *  - anything else -> throws ApiError with the server's message
 * Also emits lightweight window events (itams:api-start / itams:api-settle, itams:network-error / itams:network-ok)
 * so the PWA layer can block updates during writes and show the offline/restored notice for real request failures.
 */
import { FormError } from '../core/form.js';

export class ApiError extends Error {
    /** kind: 'http' | 'network' | 'timeout' | 'aborted' */
    constructor(message, status = 0, kind = 'http') { super(message); this.status = status; this.kind = kind; }
}

let csrf = '';
/** Called once per page load with the token the server rendered into the page. */
export function setCsrfToken(token) { csrf = token || ''; }
/** Current CSRF token (needed by keep-alive logout cleanup in pushService). */
export const csrfToken = () => csrf;

const inflight = new Map(); // identical GETs made while one is already running share that request
const TIMEOUT_MS = 20000;
let requestSeq = 0;

function emit(name, detail) {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') { return; }
    try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch (e) { /* ignore */ }
}

/** opts: { signal } to cancel from the caller, { timeout } in ms. Writes are never retried automatically. */
function send(method, path, body, opts = {}) {
    const shared = method === 'GET' && !opts.signal;
    if (shared && inflight.has(path)) { return inflight.get(path); }
    const p = request(method, path, body, opts);
    if (shared) { inflight.set(path, p); const done = () => inflight.delete(path); p.then(done, done); }
    return p;
}

async function request(method, path, body, opts) {
    const id = ++requestSeq;
    const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json', 'X-CSRF-Token': csrf } };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    const ctl = new AbortController();
    let timedOut = false;
    if (opts.signal) { if (opts.signal.aborted) { ctl.abort(); } else { opts.signal.addEventListener('abort', () => ctl.abort(), { once: true }); } }
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, opts.timeout || TIMEOUT_MS);
    init.signal = ctl.signal;
    let res, payload = null;
    emit('itams:api-start', { id, method, path });
    try {
        try { res = await fetch('/api' + path, init); } catch (e) {
            if (timedOut) { throw new ApiError('The server took too long to respond. Please try again.', 0, 'timeout'); }
            if (ctl.signal.aborted) { throw new ApiError('Request cancelled.', 0, 'aborted'); }
            emit('itams:network-error', { id, method, path });
            throw new ApiError('Cannot reach the server. Check your connection and try again.', 0, 'network');
        }
        emit('itams:network-ok', { id, method, path });
        try { payload = await res.json(); } catch (e) { payload = null; }
    } finally {
        clearTimeout(timer);
        emit('itams:api-settle', { id, method, path, ok: Boolean(res && res.ok), status: res ? res.status : 0 });
    }
    if (res.ok) { return payload ? payload.data : null; }
    if (res.status === 401) { window.location.assign('/login'); throw new ApiError('Please sign in.', 401); }
    const message = (payload && payload.error) || 'Something went wrong. Please try again.';
    const fields = (payload && payload.fields) || {};
    if (res.status === 422 && Object.keys(fields).length) { throw new FormError(fields, message); }
    throw new ApiError(message, res.status);
}

export const api = {
    get: (path, opts) => send('GET', path, undefined, opts),
    post: (path, body = {}, opts) => send('POST', path, body, opts),
    put: (path, body = {}, opts) => send('PUT', path, body, opts),
    patch: (path, body = {}, opts) => send('PATCH', path, body, opts),
    del: (path, opts) => send('DELETE', path, undefined, opts),
};
