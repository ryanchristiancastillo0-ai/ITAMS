/*
 * ITAMS shell behaviour: sidebar (collapse, accordion, floating submenus, mobile drawer), Bootstrap tooltips for
 * the collapsed rail, global search, notification read-state. Dropdowns are Bootstrap's.
 */
(function () {
    'use strict';

    var root = document.documentElement;
    var desktop = window.matchMedia('(min-width: 1024px)');
    var sidebar = document.getElementById('sidebar');
    var STORE_KEY = 'itams.sidebar';

    function store(value) { try { localStorage.setItem(STORE_KEY, value); } catch (e) { /* storage unavailable */ } }
    function isCollapsed() { return root.dataset.sidebar === 'collapsed' && desktop.matches; }

    /* ---------- Tooltips (Bootstrap) — only active while the rail is collapsed ---------- */
    var tooltips = new Map();
    if (sidebar && window.bootstrap) {
        sidebar.querySelectorAll('[data-tip]').forEach(function (el) {
            tooltips.set(el, new bootstrap.Tooltip(el, { title: el.dataset.tip, placement: 'right', trigger: 'hover focus', container: 'body' }));
        });
    }
    function syncTooltips() {
        var on = isCollapsed();
        tooltips.forEach(function (t) { if (on) { t.enable(); } else { t.hide(); t.disable(); } });
    }
    function hideTooltips() { tooltips.forEach(function (t) { t.hide(); }); }

    /* ---------- Floating submenu for the collapsed rail (appended to <body>: never clipped) ---------- */
    var flyout = null, flyoutOwner = null, flyoutTimer = null;

    function hideFlyout() {
        if (!flyout) { return; }
        var f = flyout; flyout = null;
        if (flyoutOwner) { flyoutOwner.setAttribute('aria-expanded', 'false'); flyoutOwner = null; }
        f.classList.remove('is-visible');
        setTimeout(function () { f.remove(); }, 160);
    }
    function showFlyout(btn) {
        // Wait for the collapse animation to finish, otherwise the panel anchors to a mid-transition width.
        if (sidebar.getBoundingClientRect().width > 100) { return null; }
        hideFlyout(); hideTooltips();
        var src = btn.closest('.nav-group').querySelector('.nav-sub');
        var f = document.createElement('div');
        f.className = 'flyout'; f.setAttribute('role', 'menu');
        var title = document.createElement('div'); title.className = 'flyout__title'; title.textContent = src.dataset.flyoutTitle || '';
        f.appendChild(title);
        src.querySelectorAll('a').forEach(function (a) {
            var link = a.cloneNode(true); link.setAttribute('role', 'menuitem'); f.appendChild(link);
        });
        document.body.appendChild(f);
        var r = btn.getBoundingClientRect();
        f.style.left = (r.right + 10) + 'px';
        f.style.top = Math.max(12, Math.min(r.top, window.innerHeight - f.offsetHeight - 12)) + 'px';
        requestAnimationFrame(function () { f.classList.add('is-visible'); });
        flyout = f; flyoutOwner = btn; btn.setAttribute('aria-expanded', 'true');
        return f;
    }

    /* ---------- Sidebar collapse / mobile drawer ---------- */
    function setCollapsed(collapsed) {
        root.dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
        store(collapsed ? 'collapsed' : 'expanded');
        hideFlyout();
        var text = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
        document.querySelectorAll('[data-sidebar-collapse]').forEach(function (b) {
            b.setAttribute('aria-label', text); b.dataset.tip = text; b.setAttribute('aria-expanded', String(!collapsed));
            var t = tooltips.get(b); if (t) { t.setContent({ '.tooltip-inner': text }); }
        });
        syncTooltips();
    }
    function openMobile(open) {
        if (!sidebar) { return; }
        sidebar.classList.toggle('is-open', open);
        document.body.classList.toggle('sidebar-open', open);
    }
    document.querySelectorAll('[data-sidebar-collapse]').forEach(function (btn) {
        btn.addEventListener('click', function () { setCollapsed(root.dataset.sidebar !== 'collapsed'); });
    });
    if (root.dataset.sidebar === 'collapsed') { setCollapsed(true); }
    document.querySelectorAll('[data-sidebar-open]').forEach(function (b) { b.addEventListener('click', function () { openMobile(true); }); });
    var backdrop = document.querySelector('[data-sidebar-backdrop]');
    if (backdrop) { backdrop.addEventListener('click', function () { openMobile(false); }); }
    desktop.addEventListener('change', function () { openMobile(false); hideFlyout(); syncTooltips(); });
    syncTooltips();

    /* ---------- Accordion navigation (one group open at a time; flyout when collapsed) ---------- */
    function setGroup(group, open) {
        group.classList.toggle('is-open', open);
        var btn = group.querySelector('[data-nav-toggle]');
        if (btn) { btn.setAttribute('aria-expanded', String(open)); }
    }
    document.querySelectorAll('[data-nav-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var group = btn.closest('.nav-group');
            if (isCollapsed()) {
                if (flyout && flyoutOwner === btn) { hideFlyout(); return; }
                var panel = showFlyout(btn);
                var first = panel && panel.querySelector('a'); if (first) { first.focus(); }
                return;
            }
            var willOpen = !group.classList.contains('is-open');
            document.querySelectorAll('.nav-group.is-open').forEach(function (g) { setGroup(g, false); });
            setGroup(group, willOpen);
        });
        btn.addEventListener('mouseenter', function () { if (isCollapsed()) { clearTimeout(flyoutTimer); showFlyout(btn); } });
        btn.addEventListener('mouseleave', function () { flyoutTimer = setTimeout(function () { if (flyout && !flyout.matches(':hover')) { hideFlyout(); } }, 140); });
    });
    document.addEventListener('mouseover', function (e) { if (flyout && flyout.contains(e.target)) { clearTimeout(flyoutTimer); } });
    document.addEventListener('mouseout', function (e) {
        if (flyout && flyout.contains(e.target) && !flyout.contains(e.relatedTarget) && !(flyoutOwner && flyoutOwner.contains(e.relatedTarget))) {
            flyoutTimer = setTimeout(hideFlyout, 140);
        }
    });
    document.addEventListener('click', function (e) {
        if (flyout && !flyout.contains(e.target) && !(flyoutOwner && flyoutOwner.contains(e.target))) { hideFlyout(); }
    });
    if (sidebar) {
        sidebar.addEventListener('click', function (e) { if (e.target.closest('a') && !desktop.matches) { openMobile(false); } });
        var nav = sidebar.querySelector('.sidebar__nav');
        if (nav) { nav.addEventListener('scroll', hideFlyout); }
    }
    document.addEventListener('show.bs.dropdown', function () { hideFlyout(); closeSearch(); });
    window.addEventListener('resize', hideFlyout);

    /* ---------- Global search (server-side, role-filtered; safe DOM only) ---------- */
    var box = document.querySelector('[data-search]');
    var input = box && box.querySelector('input');
    var panelEl = box && box.querySelector('.gsearch__panel');
    var clearBtn = box && box.querySelector('[data-search-clear]');
    var timer = null, ctrl = null, seq = 0, activeIdx = -1;
    var TONES = { Available: 'success', 'In Stock': 'success', Assigned: 'indigo', 'On Hold': 'warning', 'Under Repair': 'orange', Lost: 'danger', Retired: 'neutral', Pending: 'warning', Approved: 'success', Fulfilled: 'success', Completed: 'indigo', Rejected: 'danger', Cancelled: 'neutral', Open: 'warning', Active: 'success', Inactive: 'neutral', 'Waiting for Stock': 'warning', 'In Progress': 'indigo', Resolved: 'success' };

    function el(tag, cls, text) { var n = document.createElement(tag); if (cls) { n.className = cls; } if (text !== undefined) { n.textContent = text; } return n; }
    function rows() { return panelEl ? Array.prototype.slice.call(panelEl.querySelectorAll('.gres')) : []; }
    function closeSearch() {
        if (!panelEl) { return; }
        panelEl.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); activeIdx = -1;
    }
    function openSearch() { panelEl.hidden = false; input.setAttribute('aria-expanded', 'true'); }
    function setActive(i) {
        var list = rows();
        list.forEach(function (r, n) { r.classList.toggle('is-active', n === i); r.setAttribute('aria-selected', String(n === i)); });
        activeIdx = i;
        if (list[i]) { input.setAttribute('aria-activedescendant', list[i].id); list[i].scrollIntoView({ block: 'nearest' }); } else { input.removeAttribute('aria-activedescendant'); }
    }
    function message(text) { panelEl.replaceChildren(el('div', 'gsearch__empty', text)); openSearch(); }
    function resultRow(href, n) {
        var r = el(href ? 'a' : 'div', 'gres'); r.id = 'sr-' + n; r.setAttribute('role', 'option'); r.setAttribute('aria-selected', 'false');
        if (href) { r.href = href; }
        return r;
    }
    function render(data) {
        var frag = document.createDocumentFragment(), n = 0;
        (data.groups || []).forEach(function (g) {
            if (!g.items.length) { return; }
            frag.appendChild(el('div', 'gsearch__group', g.label));
            var ul = el('div', 'gsearch__list');
            g.items.forEach(function (it) {
                var r = resultRow(it.href, n++), main = el('span', 'gres__main');
                var title = el('span', 'gres__title');
                if (it.tag) { title.appendChild(el('span', 'gres__tag', it.tag)); }
                title.appendChild(document.createTextNode(it.title || ''));
                main.appendChild(title);
                if (it.meta) { main.appendChild(el('span', 'gres__meta', it.meta)); }
                if (it.productId || it.assetTag) {
                    var thumb = window.itamsSearchThumb && window.itamsSearchThumb(it);
                    if (thumb) { thumb.classList.add('gres__thumb'); r.appendChild(thumb); }
                }
                r.appendChild(main);
                if (it.badge) {
                    var b = el('span', 'badge-status badge-status--' + (TONES[it.badge] || 'neutral')); b.appendChild(el('span', 'badge-status__dot')); b.appendChild(document.createTextNode(it.badge));
                    r.appendChild(b);
                }
                ul.appendChild(r);
            });
            frag.appendChild(ul);
        });
        if (!n) { message('No results for “' + data.query + '”'); return; }
        panelEl.replaceChildren(frag); openSearch(); setActive(-1);
    }
    function run() {
        var q = input.value.trim();
        clearBtn.hidden = !input.value;
        if (q.length < 2) { closeSearch(); return; }
        if (ctrl) { ctrl.abort(); }
        ctrl = new AbortController();
        var mine = ++seq;
        var source = window.itamsSearch ? window.itamsSearch(q) : Promise.resolve({ query: q, groups: [] });
        source.then(function (data) { if (mine === seq) { render(data); } })
            .catch(function () { if (mine === seq) { message('We couldn’t search right now. Please try again.'); } });
    }
    if (input && panelEl) {
        input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 180); clearBtn.hidden = !input.value; });
        input.addEventListener('focus', function () { if (input.value.trim().length >= 2 && panelEl.childElementCount) { openSearch(); } });
        input.addEventListener('keydown', function (e) {
            var list = rows();
            if (e.key === 'ArrowDown' && !panelEl.hidden && list.length) { e.preventDefault(); setActive((activeIdx + 1) % list.length); }
            else if (e.key === 'ArrowUp' && !panelEl.hidden && list.length) { e.preventDefault(); setActive((activeIdx - 1 + list.length) % list.length); }
            else if (e.key === 'Enter') { e.preventDefault(); var r = list[activeIdx]; if (r && r.href) { window.location.href = r.href; } }
            else if (e.key === 'Escape') { if (!panelEl.hidden) { closeSearch(); } else if (input.value) { input.value = ''; clearBtn.hidden = true; } e.stopPropagation(); }
        });
        clearBtn.addEventListener('click', function () { input.value = ''; clearBtn.hidden = true; closeSearch(); input.focus(); });
        panelEl.addEventListener('mousemove', function (e) { var r = e.target.closest('.gres'); if (r) { setActive(rows().indexOf(r)); } });
        document.addEventListener('click', function (e) { if (!box.contains(e.target)) { closeSearch(); } });
        document.addEventListener('keydown', function (e) {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.focus(); input.select(); }
        });
    }

    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') { return; }
        if (flyout && flyoutOwner) { var o = flyoutOwner; hideFlyout(); o.focus(); }
        openMobile(false);
    });

    /* Notifications are rendered by core/shell.js from the demo data (per-user read state). */

    /* ---------- Auto-submitting filters ---------- */
    document.querySelectorAll('[data-autosubmit]').forEach(function (el) {
        el.addEventListener('change', function () { el.form.submit(); });
    });
})();
