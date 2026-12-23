/*
 * "More actions" popup for a table row. A single menu element lives on <body> (position:fixed), so scrolling table wrappers never
 * clip it; it flips above the trigger and clamps to the viewport when there is no room. Items run the same handlers the inline
 * buttons would have run. Listeners exist only while the menu is open.
 */
import { h } from './dom.js';
import { icon } from './icons.js';
import { hideTooltip } from './tooltip.js';

const GAP = 6, EDGE = 8;
let menu = null, opener = null, off = [];

export function closeMenu(restoreFocus = false) {
    if (!menu) { return; }
    off.forEach((fn) => fn()); off = [];
    menu.remove();
    if (opener) { opener.setAttribute('aria-expanded', 'false'); if (restoreFocus && opener.isConnected) { opener.focus(); } }
    menu = null; opener = null;
}

function place() {
    const r = opener.getBoundingClientRect(), m = menu.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    let top = r.bottom + GAP, side = 'down';
    if (top + m.height > vh - EDGE && r.top - GAP - m.height >= EDGE) { top = r.top - GAP - m.height; side = 'up'; }
    top = Math.min(Math.max(EDGE, top), Math.max(EDGE, vh - m.height - EDGE));
    const left = Math.min(Math.max(EDGE, r.right - m.width), Math.max(EDGE, vw - m.width - EDGE));
    menu.style.left = Math.round(left) + 'px'; menu.style.top = Math.round(top) + 'px'; menu.dataset.side = side;
}

/** items: normalized row-action items (see rowActions.js). A divider is inserted before the first destructive item. */
export function openMenu(trigger, items) {
    if (menu && opener === trigger) { closeMenu(true); return; }
    closeMenu();
    hideTooltip();
    opener = trigger;
    const nodes = [];
    items.forEach((i, idx) => {
        if (i.tone === 'danger' && idx > 0 && items[idx - 1].tone !== 'danger') { nodes.push(h('div', { class: 'act-menu__sep', role: 'separator' })); }
        const el = h(i.href ? 'a' : 'button', { class: 'act-menu__item act-menu__item--' + i.tone, role: 'menuitem', tabindex: '-1', ...(i.href ? { href: i.href } : { type: 'button' }) },
            icon(i.icon, 16), h('span', { text: i.title }));
        el.addEventListener('click', () => { closeMenu(false); if (i.onClick) { i.onClick(); } });
        nodes.push(el);
    });
    menu = h('div', { class: 'act-menu', role: 'menu', 'aria-label': 'More actions' }, nodes);
    document.body.append(menu);
    trigger.setAttribute('aria-expanded', 'true');
    place();
    const entries = () => [...menu.querySelectorAll('[role="menuitem"]')];
    entries()[0].focus();

    const onKey = (e) => {
        if (!menu) { return; }
        const list = entries(), at = list.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); list[(at + 1) % list.length].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); list[(at - 1 + list.length) % list.length].focus(); }
        else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
        else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
        else if (e.key === 'Tab') { closeMenu(false); }
    };
    const onDown = (e) => { if (menu && !menu.contains(e.target) && !trigger.contains(e.target)) { closeMenu(false); } };
    const onScroll = (e) => { if (menu && !menu.contains(e.target)) { closeMenu(false); } };
    const onResize = () => closeMenu(false);
    const watch = setInterval(() => { if (opener && !opener.isConnected) { closeMenu(false); } }, 200); // the row was replaced
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    off = [() => document.removeEventListener('keydown', onKey, true), () => document.removeEventListener('pointerdown', onDown, true),
        () => document.removeEventListener('scroll', onScroll, true), () => window.removeEventListener('resize', onResize), () => clearInterval(watch)];
}
