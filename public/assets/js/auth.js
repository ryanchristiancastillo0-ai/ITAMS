// Password visibility toggles on the authentication pages. Progressive enhancement only.
document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    const input = document.getElementById(btn.dataset.togglePassword);
    if (!input) return;
    btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.querySelector('[data-eye-on]').hidden = show;
        btn.querySelector('[data-eye-off]').hidden = !show;
    });
});

// Sign-in button: show "Signing in…" and block a second click while the request is in flight (the demo-role buttons are left alone: their value must be submitted).
document.querySelectorAll('form.auth-form').forEach((form) => {
    const btn = form.querySelector('.auth-submit');
    if (!btn) return;
    form.addEventListener('submit', (e) => {
        // A second submit (double click / repeated Enter) must never send a duplicate request.
        if (btn.dataset.pending === '1') { e.preventDefault(); return; }
        btn.dataset.pending = '1';
        btn.style.minWidth = btn.offsetWidth + 'px';
        setTimeout(() => {
            btn.disabled = true; btn.setAttribute('aria-busy', 'true');
            const spin = document.createElement('span'); spin.className = 'btn-spinner'; spin.setAttribute('aria-hidden', 'true');
            btn.replaceChildren(spin, document.createTextNode(btn.dataset.pendingLabel || 'Signing in…'));
        }, 0);
    });
    // Coming back with the browser Back button restores the page from cache: make the button usable again.
    window.addEventListener('pageshow', (e) => { if (e.persisted && btn.dataset.pending) { location.reload(); } });
});
