/*
 * Colour theme: light | dark | system. The first paint is handled by theme_boot() in the page <head> (no flash); this module keeps the
 * theme in step afterwards.
 *   - applyTheme(pref)  sets <html data-bs-theme>; "system" follows the operating system and only then reacts to OS changes.
 *   - setTheme(pref)    applies at once, caches it for this person in this browser, and saves it to the account (debounced; the last
 *                       choice wins, so rapid switching sends one request). Resolves { saved, error? } and never throws.
 *   - Other tabs of the same person follow through the "storage" event.
 * The cache key includes the person's id, so a shared device never applies one person's choice to another.
 */
import { api } from '../services/api.js';

export const THEMES = ['light', 'dark', 'system'];
const SAVE_DELAY = 350;
const root = document.documentElement;
const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
let userId = '', pref = THEMES.includes(root.dataset.themePref) ? root.dataset.themePref : 'light', seq = 0, installed = false;

const key = () => 'itams.theme.' + (userId || '_last');
const valid = (v) => THEMES.includes(v);
export const currentTheme = () => pref;
export const resolvedTheme = () => root.getAttribute('data-bs-theme') === 'dark' ? 'dark' : 'light';

function paint() {
    const dark = pref === 'dark' || (pref === 'system' && Boolean(mq && mq.matches));
    root.setAttribute('data-bs-theme', dark ? 'dark' : 'light');
    root.style.colorScheme = dark ? 'dark' : 'light';
    root.dataset.themePref = pref;
    document.dispatchEvent(new CustomEvent('itams:theme', { detail: { pref, resolved: dark ? 'dark' : 'light' } }));
}
function remember(v) { try { localStorage.setItem(key(), v); localStorage.setItem('itams.theme._last', v); } catch (e) { /* storage blocked: the account copy still applies */ } }

export function applyTheme(next) { if (valid(next) && next !== pref) { pref = next; } paint(); }

export function initTheme(id) {
    userId = id || '';
    if (installed) { return; }
    installed = true;
    if (mq) { mq.addEventListener('change', () => { if (pref === 'system') { paint(); } }); }
    window.addEventListener('storage', (e) => { if (e.key === key() && valid(e.newValue) && e.newValue !== pref) { pref = e.newValue; paint(); } });
}

export function setTheme(next) {
    if (!valid(next)) { return Promise.resolve({ saved: false, error: 'Unknown theme.' }); }
    pref = next; paint(); remember(next);
    const mine = ++seq;
    return new Promise((resolve) => {
        setTimeout(async () => {
            if (mine !== seq) { resolve({ saved: false, superseded: true }); return; }
            try { await api.put('/account/preferences', { theme: next }); resolve({ saved: true }); }
            catch (e) { resolve({ saved: false, error: (e && e.message) || 'Could not save your theme.' }); }
        }, SAVE_DELAY);
    });
}

/** Bring this browser in line with the account's saved choice (used when Settings opens, e.g. after changing theme on another device). */
export async function syncTheme() {
    try {
        const { theme } = await api.get('/account/preferences');
        if (valid(theme) && theme !== pref) { pref = theme; paint(); remember(theme); }
    } catch (e) { /* offline or not migrated yet: keep what is shown */ }
}
