/*
 * Region loader: load data into one part of a page with a skeleton, an error state and a Retry button.
 *
 *   const region = lazyRegion(el, { load: ({ signal }) => api.get('/x', { signal }), render: (data) => node, skeleton: () => sk.form(4) });
 *   region.run();        // start (or restart: the older request is cancelled and its late response is ignored)
 *
 * - The request starts at once. The skeleton is inserted immediately but stays invisible for 200ms (CSS), so fast responses never flash it;
 *   after 5s it adds a "taking longer" note (CSS). Nothing here slows a response down.
 * - Content that is already on screen is never replaced by a skeleton: a refresh keeps it and only swaps it when new data arrives
 *   (a failed refresh keeps the old content and reports through onStale).
 * - Only the newest request may render (sequence check + AbortController), so rapid tab switching, searching or filtering cannot show stale data.
 * - Failures render a message and a Retry button. Retrying only re-runs this loader (a read); it never repeats a write.
 * - lazyWhenVisible(el, fn) runs fn once when the element nears the viewport (IntersectionObserver).
 */
import { h } from './dom.js';
import { icon } from './icons.js';

export function lazyRegion(el, { load, render, skeleton, isEmpty, empty, onStale, timeout = 20000 }) {
    let seq = 0, ctl = null, hasContent = false, destroyed = false;

    const status = h('span', { class: 'visually-hidden', role: 'status' });
    el.prepend(status);

    function showError(err) {
        const retry = h('button', { type: 'button', class: 'btn btn-light', onclick: () => run() }, icon('arrow-right', 16), 'Try again');
        const timedOut = err && err.kind === 'timeout';
        el.replaceChildren(status, h('div', { class: 'sk-error', role: 'alert' }, icon('alert', 24),
            h('p', { class: 'sk-error__title', text: timedOut ? 'This is taking too long' : 'Could not load this section' }),
            h('span', { text: (err && err.message) || 'Something went wrong. Please try again.' }), retry));
        hasContent = false;
    }

    async function run({ silent = false } = {}) {
        if (destroyed) { return; }
        const mine = ++seq;
        if (ctl) { ctl.abort(); }
        ctl = new AbortController();
        const signal = ctl.signal;
        const keep = hasContent;                       // something useful is already shown
        el.setAttribute('aria-busy', 'true');
        if (!keep && !silent && skeleton) {
            const s = skeleton();
            el.replaceChildren(status, ...(Array.isArray(s) ? s : [s]), h('p', { class: 'sk-slow-hint', 'aria-hidden': 'true', text: 'Still loading — this is taking longer than usual.' }));
            status.textContent = 'Loading…';
        }
        const timer = setTimeout(() => { if (mine === seq) { ctl.abort(); } }, timeout);
        try {
            const data = await load({ signal });
            if (mine !== seq || destroyed) { return; }               // a newer request owns the region
            clearTimeout(timer);
            status.textContent = '';
            const node = (isEmpty && isEmpty(data) && empty) ? empty(data) : render(data);
            el.replaceChildren(status, ...(Array.isArray(node) ? node : [node]));
            hasContent = true;
        } catch (err) {
            clearTimeout(timer);
            if (mine !== seq || destroyed) { return; }
            const aborted = err && (err.kind === 'aborted' || err.name === 'AbortError');
            const e = aborted ? Object.assign(new Error('The request took too long. Please try again.'), { kind: 'timeout' }) : err;
            status.textContent = '';
            if (keep) { if (onStale) { onStale(e); } } else { showError(e); }
        } finally {
            if (mine === seq) { el.removeAttribute('aria-busy'); }
        }
    }

    return { run, cancel() { seq++; if (ctl) { ctl.abort(); } el.removeAttribute('aria-busy'); }, destroy() { destroyed = true; if (ctl) { ctl.abort(); } status.remove(); } };
}

/** Run fn once, when el is within `margin` of the viewport (or at once where IntersectionObserver is missing). Returns a cancel function. */
export function lazyWhenVisible(el, fn, margin = '200px') {
    if (!('IntersectionObserver' in window)) { fn(); return () => {}; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
}
