/*
 * Independent startup recovery for server-rendered page shells.
 *
 * This is a classic script (no imports) loaded before the application module so it still works when main.js,
 * its static dependencies, or a dynamically imported page module fails to load. It shows the existing ITAMS
 * error state after a failed module import/initialisation or after 15 seconds of loading, and removes it
 * automatically if a late response completes normally. Retry is always a user click and navigates with a GET
 * request so an earlier form submission is never repeated.
 */
(function () {
    'use strict';

    if (window.__itamsStartupRecoveryStarted) { return; }
    window.__itamsStartupRecoveryStarted = true;

    var root = document.getElementById('page-root');
    if (!root) { return; }

    var TIMEOUT_MS = 15000;
    var settled = false;
    var failed = false;
    var recoveryNode = null;
    var loadingNode = null;
    var originalLoadingDisplay = '';
    var dirty = false;
    var retrying = false;
    var observer = null;
    var timer = 0;

    // Remove the transient retry marker after a successful retry navigation.
    try {
        var initialUrl = new URL(window.location.href);
        if (initialUrl.searchParams.has('_itams_retry')) {
            initialUrl.searchParams.delete('_itams_retry');
            window.history.replaceState(window.history.state, '', initialUrl.pathname + initialUrl.search + initialUrl.hash);
        }
    } catch (e) { /* ignore */ }

    function isPending() {
        return root.getAttribute('aria-busy') === 'true';
    }

    function buildRecoveryPanel() {
        var panel = document.createElement('div');
        panel.className = 'empty-state empty-state--error';
        panel.setAttribute('role', 'alert');
        panel.setAttribute('data-itams-startup-recovery', '1');

        var iconWrap = document.createElement('span');
        iconWrap.className = 'empty-state__icon empty-state__icon--danger';
        iconWrap.setAttribute('aria-hidden', 'true');
        var glyph = document.createElement('i');
        glyph.className = 'bi bi-exclamation-triangle';
        iconWrap.appendChild(glyph);

        var title = document.createElement('h2');
        title.className = 'empty-state__title';
        title.textContent = 'We couldn’t finish loading this page';

        var text = document.createElement('p');
        text.className = 'empty-state__text';
        text.textContent = 'The page files did not load or took too long. Check your connection and try again. Your session is safe.';

        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-primary';
        button.textContent = 'Retry';
        button.setAttribute('data-itams-startup-retry', '1');
        button.addEventListener('click', retry);

        panel.append(iconWrap, title, text, button);
        return panel;
    }

    function showRecovery() {
        if (settled || recoveryNode || !isPending()) { return; }
        loadingNode = root.querySelector('.loading-state');
        if (loadingNode) {
            originalLoadingDisplay = loadingNode.style.display;
            loadingNode.style.display = 'none';
            loadingNode.hidden = true;
            root.setAttribute('data-itams-recovery', 'showing');
        }
        recoveryNode = buildRecoveryPanel();
        var pageBody = root.querySelector('.page-body');
        if (pageBody && pageBody.parentNode === root) {
            root.insertBefore(recoveryNode, pageBody);
        } else {
            root.appendChild(recoveryNode);
        }
    }

    function hideRecovery() {
        if (recoveryNode && recoveryNode.parentNode) {
            recoveryNode.parentNode.removeChild(recoveryNode);
        }
        recoveryNode = null;
        if (loadingNode && loadingNode.isConnected) {
            loadingNode.hidden = false;
            loadingNode.style.display = originalLoadingDisplay;
        }
        loadingNode = null;
        root.removeAttribute('data-itams-recovery');
    }

    function settle() {
        if (settled) { return; }
        settled = true;
        if (timer) {
            clearTimeout(timer);
            timer = 0;
        }
        hideRecovery();
        if (observer) {
            observer.disconnect();
            observer = null;
        }
        window.removeEventListener('error', onError, true);
        window.removeEventListener('unhandledrejection', onRejection);
        document.removeEventListener('input', onEdit, true);
        document.removeEventListener('change', onEdit, true);
    }

    function checkSettled() {
        if (!settled && !failed && !isPending()) { settle(); }
    }

    function isModuleUrl(value) {
        return typeof value === 'string' && /\/assets\/js\/[^?#]+\.(?:js|mjs)(?:[?#]|$)/i.test(value);
    }

    function looksLikeModuleLoadError(message) {
        return typeof message === 'string' && /(?:failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|failed to load module|module script load failed|does not provide an export named|imported binding)/i.test(message);
    }

    function onError(event) {
        if (settled || failed || !isPending()) { return; }
        var target = event && event.target;
        if (target && target !== window && target.tagName === 'SCRIPT') {
            if (target.type === 'module' || isModuleUrl(target.src)) { showRecovery(); }
            return;
        }
        var message = event && typeof event.message === 'string' ? event.message : '';
        var filename = event && typeof event.filename === 'string' ? event.filename : '';
        if (isModuleUrl(filename) || looksLikeModuleLoadError(message)) { showRecovery(); }
    }

    function onRejection(event) {
        if (settled || failed || !isPending()) { return; }
        var reason = event && event.reason;
        var message = reason && typeof reason === 'object' ? (reason.message || String(reason)) : String(reason || '');
        var stack = reason && typeof reason === 'object' && reason.stack ? String(reason.stack) : '';
        if (looksLikeModuleLoadError(message) || isModuleUrl(stack)) { showRecovery(); }
    }

    function onEdit(event) {
        if (!event.isTrusted) { return; }
        var target = event.target;
        if (target && target.closest && target.closest('form')) { dirty = true; }
    }

    function retry() {
        if (retrying) { return; }
        if (dirty) {
            var proceed = false;
            try {
                proceed = window.confirm('You have unsaved changes on this page. Reloading to retry will discard them. Continue?');
            } catch (e) { proceed = false; }
            if (!proceed) { return; }
        }
        retrying = true;
        var button = recoveryNode ? recoveryNode.querySelector('[data-itams-startup-retry]') : null;
        if (button) {
            button.disabled = true;
            button.setAttribute('aria-busy', 'true');
            button.textContent = 'Retrying…';
        }
        try {
            var url = new URL(window.location.href);
            url.searchParams.set('_itams_retry', '1');
            // GET navigation (not reload) so a POST result can never be submitted again by retrying.
            window.location.replace(url.toString());
        } catch (e) {
            retrying = false;
            if (button) {
                button.disabled = false;
                button.removeAttribute('aria-busy');
                button.textContent = 'Retry';
            }
        }
    }

    // main.js calls this when a dynamic page import or mount() fails: the recovery UI takes over so the user gets
    // the same Retry action instead of a dead-end error message. Without main.js, errors/timeout are caught above.
    window.itamsStartupFail = function () {
        if (settled || !isPending()) { return false; }
        failed = true;
        if (timer) {
            clearTimeout(timer);
            timer = 0;
        }
        showRecovery();
        return Boolean(recoveryNode);
    };

    if (!isPending()) { return; }

    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection);
    document.addEventListener('input', onEdit, true);
    document.addEventListener('change', onEdit, true);

    observer = new MutationObserver(checkSettled);
    observer.observe(root, { attributes: true, attributeFilter: ['aria-busy'], childList: true });

    timer = window.setTimeout(function () {
        if (!settled && isPending()) { showRecovery(); }
    }, TIMEOUT_MS);
})();
