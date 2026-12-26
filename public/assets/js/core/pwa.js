/*
 * Progressive Web App layer (vanilla ES module, no dependencies):
 *  - manifest resilience: validates the served manifest and falls back to a Blob manifest when hosting serves
 *    a challenge page / wrong MIME (InfinityFree);
 *  - service worker registration reuses pushService.js (one worker: /sw.js, scope "/");
 *  - automatic update prompt ("Application update available." [Update Now] [Later]) with cross-tab coordination,
 *    unsaved-form / in-flight-write protection and a single reload per version;
 *  - "Install App" profile menu item using beforeinstallprompt on Chromium and manual Share-sheet steps on iOS/Safari;
 *  - offline / restored connectivity toasts driven by both navigator events and real API failures/successes.
 * It never caches application data itself (see /sw.js) and never requests notification permission.
 */
import { h } from './dom.js';
import { icon } from './icons.js';
import { toast, toastHost } from './toast.js';
import { openModal } from './modal.js';
import { registerServiceWorker } from '../services/pushService.js';

const MANIFEST_PATH = '/manifest.webmanifest';
const INSTALL_DISMISS_KEY = 'itams.pwa.install-dismissed';
const UPDATE_LATER_KEY = 'itams.pwa.update-later';
const RELOADED_KEY = 'itams.pwa.reloaded-version';
const INSTALL_DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
const SW_UPDATE_CHECK_MS = 30 * 60 * 1000;
const BUILD_VERSION_PATH = '/app-version';
const BUILD_CHECK_MS = 5 * 60 * 1000;
const LOADING_GRACE_MS = 15000;
const OFFLINE_TEXT = "You're offline. Some features are unavailable.";
const ONLINE_TEXT = 'Internet connection restored.';
const THEME_COLORS = { light: '#2563d9', dark: '#0f141b' };

/* Kept in step with public/manifest.webmanifest. Used only when the static file cannot be read with a valid MIME. */
const FALLBACK_MANIFEST = {
    id: '/',
    name: 'IT Asset Management System',
    short_name: 'ITAMS',
    description: 'Track, assign, maintain, and audit IT assets across the organization.',
    lang: 'en',
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#f6f8fa',
    theme_color: '#2563d9',
    categories: ['business', 'productivity'],
    icons: [
        { src: '/assets/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/assets/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
};

let started = false;
let appUi = false;
let blobManifestUrl = '';

/* ---------- Small storage helpers (private mode / blocked storage safe) ---------- */

function readStorage(storage, key) {
    try { return storage.getItem(key); } catch (e) { return null; }
}
function writeStorage(storage, key, value) {
    try { storage.setItem(key, value); } catch (e) { /* ignore */ }
}
function removeStorage(storage, key) {
    try { storage.removeItem(key); } catch (e) { /* ignore */ }
}
const sessionGet = (key) => readStorage(window.sessionStorage, key);
const sessionSet = (key, value) => writeStorage(window.sessionStorage, key, value);
const localGet = (key) => readStorage(window.localStorage, key);
const localSet = (key, value) => writeStorage(window.localStorage, key, value);
const localRemove = (key) => removeStorage(window.localStorage, key);

/* ---------- Theme colour meta (address bar / standalone status bar) ---------- */

function syncThemeColor() {
    const dark = document.documentElement.getAttribute('data-bs-theme') === 'dark';
    const meta = document.getElementById('itams-theme-color') || document.querySelector('meta[name="theme-color"]');
    if (meta) { meta.setAttribute('content', dark ? THEME_COLORS.dark : THEME_COLORS.light); }
}

/* ---------- Manifest validation + Blob fallback ---------- */

function isManifestShape(data) {
    return Boolean(
        data && typeof data === 'object'
        && typeof data.name === 'string' && data.name.trim()
        && typeof data.short_name === 'string' && data.short_name.trim()
        && typeof data.start_url === 'string' && data.start_url
        && typeof data.scope === 'string' && data.scope
        && data.display === 'standalone'
        && Array.isArray(data.icons) && data.icons.length >= 2
        && data.icons.every((i) => i && typeof i.src === 'string' && typeof i.sizes === 'string' && typeof i.type === 'string')
    );
}

function absoluteManifest(manifest) {
    const origin = window.location.origin;
    const abs = (value, fallback) => new URL(value || fallback, origin).href;
    return {
        ...manifest,
        id: abs(manifest.id, '/'),
        start_url: abs(manifest.start_url, '/'),
        scope: abs(manifest.scope, '/'),
        icons: manifest.icons.map((i) => ({ ...i, src: abs(i.src, '/') })),
    };
}

function manifestLink() {
    let link = document.querySelector('link[rel="manifest"]');
    if (!link) {
        link = h('link', { rel: 'manifest', href: MANIFEST_PATH, id: 'itams-manifest', crossorigin: 'use-credentials' });
        document.head.append(link);
    } else if (!link.hasAttribute('crossorigin')) {
        // Same-origin manifest: sending credentials lets shared hosting (InfinityFree) set/read its challenge cookie.
        link.setAttribute('crossorigin', 'use-credentials');
    }
    return link;
}

function useBlobManifest(link) {
    try {
        if (blobManifestUrl) { try { URL.revokeObjectURL(blobManifestUrl); } catch (e) { /* ignore */ } }
        const payload = JSON.stringify(absoluteManifest(FALLBACK_MANIFEST));
        const blob = new Blob([payload], { type: 'application/manifest+json' });
        blobManifestUrl = URL.createObjectURL(blob);
        link.href = blobManifestUrl;
        link.dataset.manifestFallback = 'blob';
    } catch (e) {
        console.warn('ITAMS PWA: manifest fallback unavailable in this browser.', e);
    }
}

async function ensureManifest() {
    const link = manifestLink();
    try {
        const res = await fetch(MANIFEST_PATH, {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { Accept: 'application/manifest+json, application/json;q=0.9' },
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const text = await res.text();
        const looksLikeHtml = ct.includes('text/html') || /^\s*</.test(text) || /__test|aes\.js/i.test(text);
        // Hosting challenge pages return HTTP 200 HTML; a missing/incorrect MIME also fails installed browsers.
        if (!res.ok || looksLikeHtml || !(ct.includes('manifest+json') || ct.includes('application/json'))) {
            throw new Error('Manifest not served with a valid manifest MIME type.');
        }
        const data = JSON.parse(text);
        if (!isManifestShape(data)) { throw new Error('Manifest is missing required fields.'); }
        link.dataset.manifestSource = 'static';
    } catch (e) {
        useBlobManifest(link);
    }
}

/* ---------- Install experience ---------- */

let deferredPrompt = null;
let installed = false;
let installEventsBound = false;

function isStandalone() {
    try {
        if (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches
            || window.matchMedia('(display-mode: minimal-ui)').matches
            || window.matchMedia('(display-mode: fullscreen)').matches)) {
            return true;
        }
    } catch (e) { /* ignore */ }
    return window.navigator.standalone === true;
}

function isIos() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function installDismissed() {
    const at = Number(localGet(INSTALL_DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < INSTALL_DISMISS_MS;
}

function rememberInstallDismissed() {
    localSet(INSTALL_DISMISS_KEY, String(Date.now()));
    updateInstallUi();
}

/** Current install availability, read by the Settings > Install App section. */
export function getInstallState() {
    const standalone = isStandalone();
    return {
        installed: installed || standalone,
        standalone,
        canPrompt: Boolean(deferredPrompt) && !installed && !standalone,
        ios: isIos() && !installed && !standalone,
        dismissed: installDismissed(),
    };
}

function updateInstallUi() {
    if (typeof document === 'undefined') { return; }
    document.dispatchEvent(new CustomEvent('itams:pwa-install', { detail: getInstallState() }));
}

function stepRow(iconName, title, detail) {
    return h('li', { class: 'pwa-step' },
        h('span', { class: 'pwa-step__icon', 'aria-hidden': 'true' }, icon(iconName, 15)),
        h('div', { class: 'pwa-step__body' },
            h('p', { class: 'pwa-step__title', text: title }),
            h('p', { class: 'pwa-step__text', text: detail })));
}

function showIosInstructions() {
    const gotIt = h('button', { type: 'button', class: 'btn btn-primary', text: 'Got it' });
    const body = h('div', {},
        h('p', { class: 'modal-sheet__message', text: 'Add ITAMS to your Home Screen to use it like an app, full screen.' }),
        h('ol', { class: 'pwa-steps' },
            stepRow('upload', 'Open the Share menu', 'In Safari, tap the Share button in the toolbar.'),
            stepRow('plus', 'Add to Home Screen', 'Scroll the share sheet and tap Add to Home Screen.'),
            stepRow('check', 'Confirm', 'Tap Add to finish installing ITAMS.')));
    const m = openModal({ title: 'Install ITAMS', body, actions: [gotIt], size: 'sm', icon: 'download' });
    gotIt.addEventListener('click', () => m.close(true));
    m.closed.then(() => { if (!installed && !isStandalone()) { rememberInstallDismissed(); } });
}

export async function promptInstall() {
    if (deferredPrompt) {
        const promptEvent = deferredPrompt;
        deferredPrompt = null;
        try {
            promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice && choice.outcome === 'accepted') {
                installed = true;
            } else {
                rememberInstallDismissed();
            }
        } catch (e) { /* browser withdrew the prompt; leave the menu item available */ }
        updateInstallUi();
        return;
    }
    if (isIos() && !isStandalone()) { showIosInstructions(); }
}

function initInstallExperience() {
    if (installEventsBound) { return; }
    installEventsBound = true;
    window.addEventListener('beforeinstallprompt', (e) => {
        // Intentional: browsers show their own banner only if this event is not deferred. ITAMS stores the event and
        // opens the native prompt from the Settings > Install App button (a real user click), so this console
        // notice ('Banner not shown: beforeinstallpromptevent.preventDefault() called') is expected behaviour.
        e.preventDefault();
        deferredPrompt = e;
        updateInstallUi();
    });
    window.addEventListener('appinstalled', () => {
        installed = true;
        deferredPrompt = null;
        localRemove(INSTALL_DISMISS_KEY);
        updateInstallUi();
        toast('ITAMS was installed on this device.');
    });
    document.addEventListener('click', (e) => {
        if (!(e.target instanceof Element)) { return; }
        if (!e.target.closest('[data-pwa-install-btn]')) { return; }
        e.preventDefault();
        void promptInstall();
    });
    ['(display-mode: standalone)', '(display-mode: minimal-ui)', '(display-mode: fullscreen)'].forEach((q) => {
        try {
            const mq = window.matchMedia(q);
            if (mq.addEventListener) { mq.addEventListener('change', updateInstallUi); }
            else if (mq.addListener) { mq.addListener(updateInstallUi); }
        } catch (e) { /* ignore */ }
    });
    updateInstallUi();
}

/* ---------- Connectivity indicator ---------- */

let offline = typeof navigator !== 'undefined' && navigator.onLine === false;
let offlineNotified = false;
let connectivityBound = false;

function markOffline(showToast) {
    offline = true;
    if (!showToast || offlineNotified) { return; }
    offlineNotified = true;
    toast(OFFLINE_TEXT, 'danger');
}

function markOnline(showToast) {
    const wasOffline = offline || offlineNotified;
    offline = false;
    if (!wasOffline) { return; }
    offlineNotified = false;
    if (showToast) { toast(ONLINE_TEXT); }
}

function initConnectivity() {
    if (connectivityBound) { return; }
    connectivityBound = true;
    window.addEventListener('offline', () => markOffline(true));
    window.addEventListener('online', () => markOnline(true));
    // Real request failures/successes from api.js also drive the indicator (navigator.onLine is not always right).
    window.addEventListener('itams:network-error', () => markOffline(true));
    window.addEventListener('itams:network-ok', () => markOnline(true));
}

/* ---------- Update prompt, dirty-form protection, cross-tab coordination ---------- */

let hadController = false;
let updateAccepted = false;
let acceptedVersion = '';
let pendingWorker = null;
let pendingVersion = '';
let promptState = null;
let promptNode = null;
let reloading = false;
let activatedVersionHandled = '';
let currentBuild = '';
let knownBuild = '';
let lastBuildCheck = 0;
let buildWatcherBound = false;

const dirtyForms = new WeakSet();
const formSnapshots = new WeakMap();
const pendingApiForms = new Map();
const activeMutations = new Set();
let lastSubmittedForm = null;
let lastSubmittedAt = 0;
let dirtyTrackingBound = false;

function serializeForm(form) {
    const out = [];
    const els = form.elements;
    for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (!el) { continue; }
        const tag = el.tagName;
        if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') { continue; }
        if (tag === 'INPUT' && ['hidden', 'submit', 'button', 'reset', 'file', 'image'].includes(el.type)) { continue; }
        if (el.disabled) { continue; }
        const key = el.name || el.id || String(i);
        if (tag === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
            out.push(key + '=' + (el.checked ? '1' : '0'));
        } else if (tag === 'SELECT' && el.multiple) {
            out.push(key + '=' + Array.from(el.selectedOptions).map((o) => o.value).join('\u001f'));
        } else {
            out.push(key + '=' + el.value);
        }
    }
    return out.join('\u001e');
}

function initDirtyTracking() {
    if (dirtyTrackingBound) { return; }
    dirtyTrackingBound = true;

    document.addEventListener('focusin', (e) => {
        const form = e.target instanceof Element ? e.target.closest('form') : null;
        if (!form || formSnapshots.has(form) || dirtyForms.has(form)) { return; }
        formSnapshots.set(form, serializeForm(form));
    }, true);

    const onEdit = (e) => {
        if (!e.isTrusted) { return; } // programmatic fills/initialisers are not unsaved user edits
        const form = e.target instanceof Element ? e.target.closest('form') : null;
        if (form) { dirtyForms.add(form); }
    };
    document.addEventListener('input', onEdit, true);
    document.addEventListener('change', onEdit, true);

    document.addEventListener('reset', (e) => {
        const form = e.target;
        if (!(form instanceof HTMLFormElement)) { return; }
        dirtyForms.delete(form);
        formSnapshots.delete(form);
    }, true);

    document.addEventListener('submit', (e) => {
        const form = e.target;
        if (!(form instanceof HTMLFormElement)) { return; }
        lastSubmittedForm = form;
        lastSubmittedAt = Date.now();
    }, true);

    window.addEventListener('itams:api-start', (e) => {
        const d = e.detail || {};
        if (!d.method || d.method === 'GET') { return; }
        activeMutations.add(d.id);
        if (lastSubmittedForm && lastSubmittedForm.isConnected && Date.now() - lastSubmittedAt < 2000) {
            pendingApiForms.set(d.id, lastSubmittedForm);
            lastSubmittedForm = null;
        }
    });

    window.addEventListener('itams:api-settle', (e) => {
        const d = e.detail || {};
        activeMutations.delete(d.id);
        const form = pendingApiForms.get(d.id);
        if (!form) { return; }
        pendingApiForms.delete(d.id);
        if (d.ok) {
            dirtyForms.delete(form);
            formSnapshots.delete(form);
        }
    });
}

/** A normal initial load is protected briefly; a stuck loading indicator must not block updates forever. */
function isLoadingWithinGrace() {
    const pageRoot = document.getElementById('page-root');
    const loading = (pageRoot && pageRoot.getAttribute('aria-busy') === 'true')
        || Boolean(document.querySelector('.loading-state'));
    if (!loading) { return false; }
    try { return performance.now() < LOADING_GRACE_MS; } catch (e) { return false; }
}

/** True while a save/action is in flight, a modal is open, or any visible form has unsaved edits. */
function isBusyOrDirty() {
    if (activeMutations.size > 0) { return true; }
    if (document.querySelector('dialog[open], .modal-sheet.is-busy, [data-pending="1"], .btn[aria-busy="true"]')) { return true; }
    if (isLoadingWithinGrace()) { return true; }
    const forms = document.querySelectorAll('form');
    for (const form of forms) {
        if (!form.isConnected) { continue; }
        if (formSnapshots.has(form)) {
            if (serializeForm(form) !== formSnapshots.get(form)) { return true; }
        } else if (dirtyForms.has(form)) {
            return true;
        }
    }
    return false;
}

function clearPrompt() {
    if (!promptNode) { return; }
    const node = promptNode;
    promptNode = null;
    node.classList.remove('is-in');
    setTimeout(() => node.remove(), 200);
}

function renderUpdatePrompt() {
    if (!promptState || !appUi) { return; }
    clearPrompt();
    const activated = promptState.activated;
    const message = activated
        ? 'Application updated. Reload when you finish your current work.'
        : 'Application update available.';
    const primaryLabel = activated ? 'Reload' : 'Update Now';
    const body = h('div', { class: 'pwa-toast__body' },
        h('span', { class: 'pwa-toast__message', text: message }),
        h('div', { class: 'pwa-toast__actions' },
            h('button', { type: 'button', class: 'pwa-toast__btn pwa-toast__btn--primary', text: primaryLabel, onclick: onUpdateAction }),
            h('button', { type: 'button', class: 'pwa-toast__btn', text: 'Later', onclick: onUpdateLater })));
    const node = h('div', {
        class: 'toast-item pwa-toast',
        role: 'status',
        'aria-live': 'polite',
        'data-pwa-update': promptState.version,
    }, icon('download', 16), body);
    toastHost().append(node);
    promptNode = node;
    requestAnimationFrame(() => node.classList.add('is-in'));
}

function reloadOnce(version) {
    if (reloading) { return; }
    const marker = String(version || 'update');
    const previous = sessionGet(RELOADED_KEY) || '';
    const sep = previous.lastIndexOf('|');
    const previousMarker = sep >= 0 ? previous.slice(0, sep) : '';
    const previousAt = sep >= 0 ? Number(previous.slice(sep + 1)) : 0;
    // Ignore a stale marker from an earlier deployment, but never reload twice for the same activation.
    if (previousMarker === marker && Date.now() - previousAt < 30000) {
        clearPrompt();
        promptState = null;
        return;
    }
    reloading = true;
    sessionSet(RELOADED_KEY, marker + '|' + Date.now());
    window.location.reload();
}

function askWorkerVersion(worker) {
    return new Promise((resolve) => {
        if (!worker) { resolve(''); return; }
        let settled = false;
        let timer = 0;
        const done = (value) => {
            if (settled) { return; }
            settled = true;
            if (timer) { clearTimeout(timer); }
            resolve(String(value || 'pending'));
        };
        let channel = null;
        try { channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null; } catch (e) { channel = null; }
        if (!channel) { done('pending'); return; }
        channel.port1.onmessage = (e) => {
            const d = e.data || {};
            if (d.type === 'itams:version') { done(d.version || 'pending'); }
        };
        try { worker.postMessage({ type: 'itams:get-version' }, [channel.port2]); } catch (e) { done('pending'); return; }
        timer = setTimeout(() => done('pending'), 1000);
    });
}

async function offerUpdate(worker) {
    if (!worker || !appUi) { return; }
    const version = await askWorkerVersion(worker);
    if (!version) { return; }
    if (sessionGet(UPDATE_LATER_KEY) === version) { return; }
    pendingWorker = worker;
    pendingVersion = version;
    promptState = { version, activated: false };
    renderUpdatePrompt();
}

function offerBuildUpdate(version) {
    if (!appUi || !version) { return; }
    const marker = 'build:' + version;
    if (sessionGet(UPDATE_LATER_KEY) === marker) { return; }
    if (promptState && promptState.version === marker) { return; }
    // Any existing prompt already offers a safe reload (and picks up the new build) or asks to finish current work.
    if (promptState) { return; }
    pendingWorker = null;
    pendingVersion = marker;
    promptState = { version: marker, activated: false, buildUpdate: true };
    renderUpdatePrompt();
}

function currentBuildVersion() {
    const meta = document.querySelector('meta[name="itams-build"]');
    return meta ? String(meta.getAttribute('content') || '').trim() : '';
}

async function checkForDeployment() {
    if (!appUi || !currentBuild || !navigator.onLine || document.visibilityState !== 'visible') { return; }
    const now = Date.now();
    if (now - lastBuildCheck < BUILD_CHECK_MS) { return; }
    lastBuildCheck = now;
    try {
        const res = await fetch(BUILD_VERSION_PATH, {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
        });
        if (!res.ok) { return; }
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json')) { return; }
        const data = await res.json();
        const remote = data && typeof data.version === 'string' ? data.version.trim() : '';
        if (!remote || remote === currentBuild || remote === knownBuild) { return; }
        knownBuild = remote;
        offerBuildUpdate(remote);
    } catch (e) { /* offline or hosting challenge: try again on a later check */ }
}

function initDeploymentWatcher() {
    currentBuild = currentBuildVersion();
    if (!currentBuild || buildWatcherBound) { return; }
    buildWatcherBound = true;
    lastBuildCheck = Date.now();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') { void checkForDeployment(); }
    });
    window.addEventListener('focus', () => { void checkForDeployment(); });
    setInterval(() => { void checkForDeployment(); }, BUILD_CHECK_MS);
}

function handleActivation(version) {
    if (!appUi) { return; }
    // First-ever install claims this page via clients.claim(); it must not reload or show an update prompt.
    if (!hadController && !updateAccepted) { return; }
    const marker = String(version || pendingVersion || 'update');
    if (activatedVersionHandled === marker) { return; }
    activatedVersionHandled = marker;
    if (isBusyOrDirty()) {
        pendingVersion = marker;
        promptState = { version: marker, activated: true };
        renderUpdatePrompt();
    } else {
        reloadOnce(marker);
    }
}

function onUpdateAction() {
    if (!promptState) { return; }
    const { version, activated } = promptState;
    if (isBusyOrDirty()) {
        toast(activated
            ? 'Save or finish your current work, then choose Reload again.'
            : 'Save or finish your current work before updating.', 'danger');
        return;
    }
    if (activated) {
        reloadOnce(version);
        return;
    }
    if (promptState.buildUpdate) {
        reloadOnce(version);
        return;
    }
    if (!pendingWorker) {
        promptState = null;
        clearPrompt();
        return;
    }
    updateAccepted = true;
    acceptedVersion = version;
    clearPrompt();
    try {
        pendingWorker.postMessage({ type: 'itams:skip-waiting' });
    } catch (e) {
        updateAccepted = false;
        acceptedVersion = '';
        promptState = { version, activated: false };
        renderUpdatePrompt();
        toast('Could not start the update. Please reload the page.', 'danger');
    }
}

function onUpdateLater() {
    if (!promptState) { return; }
    if (!promptState.activated) { sessionSet(UPDATE_LATER_KEY, promptState.version); }
    clearPrompt();
    promptState = null;
    pendingWorker = null;
}

function watchRegistration(reg) {
    if (reg.waiting && navigator.serviceWorker.controller) {
        offerUpdate(reg.waiting);
    }
    reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) { return; }
        worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                offerUpdate(worker);
            }
        });
    });
    let lastCheck = Date.now();
    const checkForUpdate = () => {
        if (!navigator.onLine || document.visibilityState !== 'visible') { return; }
        const now = Date.now();
        if (now - lastCheck < SW_UPDATE_CHECK_MS) { return; }
        lastCheck = now;
        reg.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', checkForUpdate);
    // Keeps checking while the app stays open in standalone mode; throttled in background tabs by the browser.
    setInterval(checkForUpdate, SW_UPDATE_CHECK_MS);
}

async function initServiceWorker() {
    if (!('serviceWorker' in navigator)) { return; }
    hadController = Boolean(navigator.serviceWorker.controller);
    if (appUi) {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!hadController && !updateAccepted) { return; }
            handleActivation(acceptedVersion || pendingVersion || 'update');
        });
        navigator.serviceWorker.addEventListener('message', (event) => {
            const data = event.data || {};
            if (data.type === 'itams:sw-activated') {
                handleActivation(String(data.version || pendingVersion || 'update'));
            }
        });
    }
    let reg;
    try {
        reg = await registerServiceWorker();
    } catch (e) {
        console.warn('ITAMS PWA: service worker registration failed; the app continues without offline support.', e);
        return;
    }
    if (reg && appUi) { watchRegistration(reg); }
}

/** Called once per page from main.js (app UI) or pwa-auth.js (manifest + worker registration only). */
export function initPwa(options = {}) {
    if (started || typeof window === 'undefined') { return; }
    started = true;
    appUi = options.ui !== false;
    syncThemeColor();
    document.addEventListener('itams:theme', syncThemeColor);
    ensureManifest();
    if (!appUi) {
        registerServiceWorker().catch((e) => {
            console.warn('ITAMS PWA: service worker registration failed; the app continues without offline support.', e);
        });
        return;
    }
    initDirtyTracking();
    initConnectivity();
    initInstallExperience();
    initDeploymentWatcher();
    initServiceWorker();
}
