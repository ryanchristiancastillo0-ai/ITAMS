/* Page bootstrap: sets the demo identity, wires the shared shell, then loads the module named by #page-root[data-page]. */
import { errorState } from './core/ui.js';
import { setActor, applyReference } from './services/store.js';
import { api, setCsrfToken } from './services/api.js';
import { initPortal, watchLinks } from './core/portal.js';
import { initShell } from './core/shell.js';
import { initConfirm } from './core/confirm.js';
import { initTheme } from './core/theme.js';
import { initPush } from './services/pushService.js';
import { initPwa } from './core/pwa.js';
import { initAvatarFallbacks } from './core/avatar.js';
import { initProductImageFallbacks, productImageFor, productImageForAsset } from './core/productImage.js';

// Legacy page-name aliases: server config or cached HTML from an older deployment may still emit the previous
// module name. The Analytics controller was renamed to asset-reports.js so URL-based tracking filters can never
// block it; the public page identifier (/analytics) is unchanged.
const PAGE_ALIASES = {
    'shared/analytics/analytics': 'shared/analytics/asset-reports',
};

const ctxEl = document.getElementById('itams-ctx');
if (ctxEl) {
    const ctx = JSON.parse(ctxEl.textContent);
    // `roleId` and `caps` come from the server's role and permission config; services check them before changing data.
    setActor({ ...ctx.user, role: ctx.roleLabel, roleId: ctx.role, prefix: ctx.prefix, caps: ctx.caps });
    setCsrfToken(ctx.csrf);
    initPortal(ctx.prefix);
    watchLinks();
    initAvatarFallbacks();
    initProductImageFallbacks();
    // Global search results (app.js, a classic script) get the shared product thumbnail for item-level results.
    window.itamsSearchThumb = (it) => (it && it.productId ? productImageFor(it.productId, { size: 'sm' }) : it && it.assetTag ? productImageForAsset(it.assetTag, { size: 'sm' }) : null);
    // Header search (wired in app.js) queries the backend REST API so results come from real records.
    window.itamsSearch = (q) => api.get('/search?q=' + encodeURIComponent(String(q || '').trim()));
    initShell();
    initConfirm();
    initPush();
    initPwa();
    initTheme(ctx.user.id);

    const root = document.getElementById('page-root');
    if (root) {
        const page = root.dataset.page || '';
        const args = JSON.parse(root.dataset.args || '{}');
        // Server-rendered pages ship their structure inside .page-body (hidden until the module has filled it);
        // other pages get an empty body that the module builds entirely.
        const rendered = root.querySelector('.page-body[data-server-rendered]');
        const body = rendered || document.createElement('div');
        if (!rendered) { body.className = 'page-body'; }

        (async () => {
            let startupFailed = false;
            try {
                if (!/^[a-z0-9\-]+(\/[a-z0-9\-]+)*$/.test(page)) { throw new Error('bad page'); }
                // Bring the browser store's reference lists in line with the database before any page reads them. The page script downloads at the same time
                // (it does not depend on the lists), so the two waits overlap instead of adding up.
                const reference = api.get('/reference').then(applyReference).catch((e) => console.warn('Could not load reference data from the server.', e));
                // Canonical module URL: the PHP-generated import map resolves it to this page module's own versioned
                // URL, so changing only a nested module (for example modal.js) changes its URL without touching main.js.
                const moduleName = PAGE_ALIASES[page] || page;
                const pageUrl = '/assets/js/pages/' + moduleName + '.js';
                const [mod] = await Promise.all([import(pageUrl), reference]);
                await mod.mount(body, { ctx, args });
            } catch (err) {
                console.error(err);
                // Prefer the standalone recovery panel (existing ITAMS error state + Retry). Keep aria-busy set so
                // its late-success watcher cannot dismiss the failed state. Fall back to the inline error without it.
                if (typeof window.itamsStartupFail === 'function' && window.itamsStartupFail(err)) {
                    startupFailed = true;
                } else {
                    body.replaceChildren(errorState());
                }
            }
            if (startupFailed) { return; }
            root.removeAttribute('aria-busy');
            if (rendered) { root.querySelector('.loading-state')?.remove(); body.hidden = false; }
            else { root.querySelector('.loading-state')?.replaceWith(body); }
        })();
    }
}
