import { h, nextId } from './dom.js';

/** Accessible tabs (arrow keys, Home/End). panels: [{ id, label, content: Node }]; initial is a location hash. */
export function tabs(panels, initial) {
    const base = nextId('tabs');
    const list = h('div', { class: 'tabs__list', role: 'tablist' });
    const root = h('div', { class: 'tabs' }, list);
    const btns = [], bodies = [];
    function select(i, focus) {
        btns.forEach((b, n) => { b.setAttribute('aria-selected', String(n === i)); b.tabIndex = n === i ? 0 : -1; bodies[n].hidden = n !== i; });
        if (focus) { btns[i].focus(); }
        try { history.replaceState(null, '', '#' + panels[i].id); } catch (e) { /* ignore */ }
    }
    panels.forEach((p, i) => {
        const b = h('button', { type: 'button', class: 'tabs__tab', role: 'tab', id: base + '-t' + i, 'aria-controls': base + '-p' + i, text: p.label, onclick: () => select(i) });
        b.addEventListener('keydown', (e) => {
            const k = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: panels.length - 1 }[e.key];
            if (k !== undefined) { e.preventDefault(); select((k + panels.length) % panels.length, true); }
        });
        const body = h('div', { class: 'tabs__panel', role: 'tabpanel', id: base + '-p' + i, 'aria-labelledby': base + '-t' + i, tabindex: 0 }, p.content);
        btns.push(b); bodies.push(body); list.append(b); root.append(body);
    });
    select(Math.max(0, panels.findIndex((p) => '#' + p.id === initial)), false);
    return root;
}

/**
 * Wire up tabs whose markup is already in the page (rendered by PHP: components/detail-frame.php).
 * Same behaviour as tabs(): arrow keys, Home/End, aria-selected, location hash. Returns { panel(id), label(id, text) }.
 */
export function hydrateTabs(root, initial) {
    const btns = [...root.querySelectorAll(':scope > .tabs__list > [role="tab"]')];
    const bodies = [...root.querySelectorAll(':scope > [role="tabpanel"]')];
    const ids = btns.map((b) => b.dataset.tab);
    function select(i, focus) {
        btns.forEach((b, n) => { b.setAttribute('aria-selected', String(n === i)); b.tabIndex = n === i ? 0 : -1; bodies[n].hidden = n !== i; });
        if (focus) { btns[i].focus(); }
        try { history.replaceState(null, '', '#' + ids[i]); } catch (e) { /* ignore */ }
    }
    btns.forEach((b, i) => {
        b.addEventListener('click', () => select(i));
        b.addEventListener('keydown', (e) => {
            const k = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: btns.length - 1 }[e.key];
            if (k !== undefined) { e.preventDefault(); select((k + btns.length) % btns.length, true); }
        });
    });
    select(Math.max(0, ids.findIndex((id) => '#' + id === initial)), false);
    return { panel: (id) => bodies[ids.indexOf(id)], label: (id, text) => { btns[ids.indexOf(id)].textContent = text; }, select: (id) => select(Math.max(0, ids.indexOf(id)), false) };
}
