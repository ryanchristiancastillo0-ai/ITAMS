/*
 * Reusable confirmation for server-rendered actions (forms and links), driven by data attributes.
 * Any element added later (pages, partials, JS) works without wiring because the listeners are delegated on document.
 *
 *   <form method="post" action="/logout" data-confirm="Sign out?"
 *         data-confirm-message="You will need to sign in again." data-confirm-label="Sign out"
 *         data-confirm-tone="primary" data-confirm-icon="box-arrow-right">
 *
 *   <a href="/somewhere" data-confirm="Leave this page?" data-confirm-message="..." data-confirm-label="Leave">…</a>
 *
 * For actions written in JavaScript, call confirmDialog() from core/modal.js directly.
 */
import { confirmDialog } from './modal.js';

const options = (el) => ({
    title: el.dataset.confirm || 'Are you sure?',
    message: el.dataset.confirmMessage || '',
    confirmLabel: el.dataset.confirmLabel || 'Confirm',
    cancelLabel: el.dataset.confirmCancel || 'Cancel',
    tone: el.dataset.confirmTone === 'danger' ? 'danger' : 'primary',
    icon: el.dataset.confirmIcon || undefined,
});

function bind() {
    if (document.documentElement.dataset.confirmReady === '1') { return; }
    document.documentElement.dataset.confirmReady = '1';

    // Forms: intercept the submit, ask first, then submit natively (CSRF hidden inputs stay untouched).
    document.addEventListener('submit', (e) => {
        const form = e.target instanceof HTMLFormElement ? e.target : null;
        if (!form || !form.hasAttribute('data-confirm')) { return; }
        e.preventDefault();
        confirmDialog(options(form)).then((ok) => {
            // submit() sends the form natively without firing the submit event again.
            if (ok) { HTMLFormElement.prototype.submit.call(form); }
        });
    });

    // Links: ask before navigating.
    document.addEventListener('click', (e) => {
        const link = e.target instanceof Element ? e.target.closest('a[href][data-confirm]') : null;
        if (!link || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) { return; }
        if (link.target && link.target !== '_self') { return; }
        e.preventDefault();
        confirmDialog(options(link)).then((ok) => { if (ok) { window.location.assign(link.href); } });
    });
}

/** Wire data-confirm on forms and links once for the whole page. Safe to call on every page. */
export function initConfirm() { bind(); }
