/*
 * Shared tooltip for icon-only controls. One delegated listener set on the document and one shared bubble, so rows that are
 * re-rendered (dataTable.setRows, pagination, filters) need no per-element setup or cleanup.
 *
 * Mark any element with data-tt-title (required) and data-tt-desc (optional). Visible on hover (after a short delay) and keyboard
 * focus; dismissed by Escape, click, scroll, resize or when the element leaves the page. The bubble is position:fixed on <body>,
 * so scrolling tables never clip it, and it flips / clamps to stay inside the viewport.
 */
const DELAY = 300, GAP = 8, EDGE = 8;
let bubble = null, titleEl = null, descEl = null, current = null, timer = 0, watch = 0;

function ensure() {
    if (bubble) { return; }
    bubble = document.createElement('div');
    bubble.className = 'itams-tip'; bubble.id = 'itams-tip'; bubble.setAttribute('role', 'tooltip');
    titleEl = document.createElement('div'); titleEl.className = 'itams-tip__title';
    descEl = document.createElement('div'); descEl.className = 'itams-tip__desc';
    bubble.append(titleEl, descEl);
    document.body.append(bubble);
}

const targetOf = (node) => (node && node.closest ? node.closest('[data-tt-title]') : null);
/** On narrow card layouts the action label is printed on the button, so no tooltip is needed. */
const hasVisibleText = (el) => { const t = el.querySelector('.act__text'); return Boolean(t && t.offsetParent !== null); };

function place(el) {
    const r = el.getBoundingClientRect(), b = bubble.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    let side = 'top', top = r.top - b.height - GAP;
    if (top < EDGE) { side = 'bottom'; top = r.bottom + GAP; }
    if (top + b.height > vh - EDGE) { top = Math.max(EDGE, vh - b.height - EDGE); }
    const left = Math.min(Math.max(EDGE, r.left + r.width / 2 - b.width / 2), Math.max(EDGE, vw - b.width - EDGE));
    bubble.style.left = Math.round(left) + 'px';
    bubble.style.top = Math.round(top) + 'px';
    bubble.dataset.side = side;
}

export function hideTooltip() {
    clearTimeout(timer); timer = 0;
    clearInterval(watch); watch = 0;
    if (current) { current.removeAttribute('aria-describedby'); current = null; }
    if (bubble) { bubble.classList.remove('is-visible'); }
}

function show(el) {
    if (!el.isConnected || hasVisibleText(el)) { return; }
    ensure();
    if (current && current !== el) { current.removeAttribute('aria-describedby'); }
    current = el;
    titleEl.textContent = el.dataset.ttTitle;
    descEl.textContent = el.dataset.ttDesc || '';
    descEl.hidden = !el.dataset.ttDesc;
    el.setAttribute('aria-describedby', bubble.id);
    bubble.style.left = '0px'; bubble.style.top = '0px';
    place(el);
    bubble.classList.add('is-visible');
    clearInterval(watch);
    watch = setInterval(() => { if (!current || !current.isConnected) { hideTooltip(); } }, 200); // the row was replaced under us
}

function schedule(el) {
    hideTooltip();
    timer = setTimeout(() => { timer = 0; if (el.isConnected && el.matches(':hover')) { show(el); } }, DELAY);
}

let installed = false;
export function installTooltips() {
    if (installed) { return; }
    installed = true;
    document.addEventListener('pointerover', (e) => {
        if (e.pointerType !== 'mouse') { return; }
        const el = targetOf(e.target);
        if (el && el !== current) { schedule(el); }
    });
    document.addEventListener('pointerout', (e) => {
        if (e.pointerType !== 'mouse') { return; }
        const el = targetOf(e.target);
        if (el && !el.contains(e.relatedTarget)) { hideTooltip(); }
    });
    document.addEventListener('focusin', (e) => {
        const el = targetOf(e.target);
        if (el && el.matches(':focus-visible')) { hideTooltip(); show(el); }
    });
    document.addEventListener('focusout', (e) => { if (targetOf(e.target)) { hideTooltip(); } });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (current || timer)) { hideTooltip(); } });
    document.addEventListener('pointerdown', hideTooltip, true);
    document.addEventListener('scroll', hideTooltip, true);
    window.addEventListener('resize', hideTooltip);
}
installTooltips();
