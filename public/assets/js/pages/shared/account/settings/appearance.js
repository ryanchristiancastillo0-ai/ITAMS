/*
 * Appearance: Light / Dark / System. Three selectable preview cards built from HTML and CSS (no images). Choosing one applies the theme at once
 * and saves it to the account automatically; if the account cannot be updated the theme still applies on this device and a message says so.
 */
import { h, nextId } from '../../../../core/dom.js';
import { currentTheme, setTheme, syncTheme } from '../../../../core/theme.js';

const OPTIONS = [
    { value: 'light', label: 'Light', note: 'White surfaces with the standard blue accent.' },
    { value: 'dark', label: 'Dark', note: 'Charcoal surfaces that are easier on the eyes at night.' },
    { value: 'system', label: 'System', note: 'Follows your device and switches automatically.' },
];

/** A miniature app window: sidebar, topbar, small cards and a table. `tone` picks fixed light/dark colours, independent of the live theme. */
function miniature(tone) {
    const line = (w) => h('i', { class: 'tp__line', style: `width:${w}%` });
    return h('span', { class: 'tp tp--' + tone, 'aria-hidden': 'true' },
        h('span', { class: 'tp__side' }, h('i', { class: 'tp__brand' }), line(80), line(65), line(75), line(55)),
        h('span', { class: 'tp__main' },
            h('span', { class: 'tp__top' }, h('i', { class: 'tp__search' }), h('i', { class: 'tp__dot' })),
            h('span', { class: 'tp__cards' }, h('i', { class: 'tp__card' }), h('i', { class: 'tp__card' }), h('i', { class: 'tp__card tp__card--accent' })),
            h('span', { class: 'tp__table' }, h('i', { class: 'tp__row tp__row--head' }), h('i', { class: 'tp__row' }), h('i', { class: 'tp__row' }), h('i', { class: 'tp__row' }))));
}

const preview = (value) => value === 'system'
    ? h('span', { class: 'tp-split', 'aria-hidden': 'true' }, h('span', { class: 'tp-split__half tp-split__half--l' }, miniature('light')), h('span', { class: 'tp-split__half tp-split__half--r' }, miniature('dark')))
    : miniature(value);

export function init({ body }) {
    let loaded = false;
    const status = h('p', { class: 'settings-status', role: 'status', 'aria-live': 'polite' });
    const group = h('div', { class: 'theme-grid', role: 'radiogroup', 'aria-label': 'Theme' });
    const name = nextId('theme');
    const inputs = OPTIONS.map((o) => {
        const input = h('input', { type: 'radio', class: 'theme-card__input', name, value: o.value, id: name + '-' + o.value, checked: o.value === currentTheme() });
        input.addEventListener('change', async () => {
            if (!input.checked) { return; }
            status.textContent = 'Saving…';
            const out = await setTheme(o.value);
            if (out.superseded) { return; }                    // a newer choice is being saved
            status.textContent = out.saved ? 'Saved to your account.' : 'Applied on this device. It could not be saved to your account right now.';
        });
        group.append(h('label', { class: 'theme-card', for: input.id },
            input, preview(o.value),
            h('span', { class: 'theme-card__meta' }, h('span', { class: 'theme-card__radio', 'aria-hidden': 'true' }), h('span', { class: 'theme-card__name', text: o.label })),
            h('span', { class: 'theme-card__note', text: o.note })));
        return input;
    });
    const reflect = () => inputs.forEach((i) => { i.checked = i.value === currentTheme(); });
    document.addEventListener('itams:theme', () => { if (body.isConnected) { reflect(); } });
    body.append(group, status);
    return {
        load: () => { if (loaded) { return; } loaded = true; syncTheme().then(reflect); },   // pick up a choice made on another device
        isDirty: () => false,
    };
}
