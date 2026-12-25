/*
 * Settings: a local section menu (rendered by app/Views/pages/shared/account/settings.php) plus one area per section.
 * Sections are chosen with the URL hash (#appearance), built and loaded the first time they are opened, then kept in the page (hidden) so
 * unsaved edits survive switching sections. The menu only lists sections the person may use; Organization also needs settings.system.
 */
import { can } from '../../../core/page.js';
import * as account from './settings/account.js';
import * as appearance from './settings/appearance.js';
import * as install from './settings/install.js';
import * as notifications from './settings/notifications.js';
import * as security from './settings/security.js';
import * as organization from './settings/organization.js';

const MODULES = { account, appearance, install, notifications, security, organization };

export async function mount(root, { ctx }) {
    const nav = [...root.querySelectorAll('[data-nav]')];
    const select = root.querySelector('#settings-select');
    const sections = new Map([...root.querySelectorAll('[data-section]')].map((el) => [el.dataset.section, el]));
    const live = new Map();   // section id -> { load, isDirty }
    let current = '';

    function open(id) {
        if (!sections.has(id) || (id === 'organization' && !can(ctx, 'settings.system'))) { id = 'account'; }
        if (id === current) { return; }
        current = id;
        sections.forEach((el, key) => { el.hidden = key !== id; });
        nav.forEach((a) => { if (a.dataset.nav === id) { a.setAttribute('aria-current', 'page'); } else { a.removeAttribute('aria-current'); } });
        if (select) { select.value = id; }
        if (!live.has(id)) {
            const el = sections.get(id);
            const api = MODULES[id].init({ ctx, body: el.querySelector('[data-body]'), actions: el.querySelector('[data-actions]') });
            live.set(id, api);
            api.load();
        }
    }

    const fromHash = () => open(location.hash.replace('#', ''));
    window.addEventListener('hashchange', () => { if (root.isConnected) { fromHash(); } });
    if (select) { select.addEventListener('change', () => { location.hash = select.value; }); }
    window.addEventListener('beforeunload', (e) => { if ([...live.values()].some((s) => s.isDirty())) { e.preventDefault(); e.returnValue = ''; } });
    fromHash();
}
