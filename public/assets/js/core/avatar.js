/* Shared avatar component for JavaScript-rendered UI (pairs with renderAvatar() in app/Core/helpers.php).
 * A local silhouette placeholder is always behind the photo, so null/empty/invalid/failed URLs never show a broken icon. */
import { h } from './dom.js';
import { getState } from '../services/store.js';
import { isValidImageUrl } from './image.js';
import { employeeHref } from './idMask.js';

export const AVATAR_SIZES = { xs: 24, sm: 28, md: 36, lg: 44, xl: 56, '2xl': 72, '3xl': 96 };

/** Same validation rules as avatar_url_is_valid() in PHP: local absolute paths or HTTPS URLs only. */
export function isValidAvatarUrl(value) {
    return isValidImageUrl(value, 600);
}

/** Create the shared avatar element: createAvatar({ src, name, size: 'md', className: '', eager: false }). */
export function createAvatar({ src = null, name = '', size = 'md', className = '', eager = false, decorative = false } = {}) {
    const sizeKey = Object.prototype.hasOwnProperty.call(AVATAR_SIZES, size) ? size : 'md';
    const px = AVATAR_SIZES[sizeKey];
    const label = String(name ?? '').trim();
    const hidden = decorative || label === '';
    const wrap = h('span', {
        class: 'avatar avatar--' + sizeKey + (className ? ' ' + className : ''),
        role: hidden ? null : 'img',
        'aria-label': hidden ? null : label + ' profile picture',
        'aria-hidden': hidden ? 'true' : null,
    });
    const url = isValidAvatarUrl(src) ? src.trim() : '';
    if (url) {
        const img = h('img', {
            class: 'avatar__img', src: url, alt: '', width: px, height: px,
            loading: eager ? 'eager' : 'lazy', decoding: 'async', referrerpolicy: 'no-referrer',
        });
        img.addEventListener('error', () => {
            img.hidden = true;
            img.classList.add('is-failed');
            wrap.classList.add('avatar--fallback');
        }, { once: true });
        wrap.append(img);
    }
    return wrap;
}

/** Avatar URL for a demo-store/reference employee id (null when unknown/not set). */
export function avatarUrlForEmployee(employeeId) {
    try {
        const state = getState();
        const employee = (state.employees || []).find((e) => e && e.id === employeeId);
        return employee && typeof employee.avatarUrl === 'string' ? employee.avatarUrl : null;
    } catch (e) { return null; }
}

/** Avatar for a demo-store/reference employee id (avatarUrl synced from /api/reference). */
export function avatarForEmployee(employeeId, { size = 'md', className = '', eager = false } = {}) {
    try {
        const state = getState();
        const employee = (state.employees || []).find((e) => e && e.id === employeeId);
        return createAvatar({ src: employee ? employee.avatarUrl : null, name: employee ? employee.name : '', size, className, eager });
    } catch (e) {
        return createAvatar({ size, className });
    }
}

/** Inline avatar + masked profile link for a demo/reference employee id (detail panels, activity rows). */
export function personInlineForEmployee(name, employeeId, size = 'sm') {
    const text = h('span', { text: name || '' });
    return h('span', { class: 'person-inline' }, avatarForEmployee(employeeId, { size }),
        employeeId && name ? h('a', { class: 'row-link', href: employeeHref(employeeId), text: name }) : text);
}

/** Horizontal identity cell: avatar + name + secondary line (employee/user tables). */
export function personCell(name, sub, avatarUrl, size = 'md') {
    return h('div', { class: 'person-cell' },
        createAvatar({ src: avatarUrl, name: name || '', size }),
        h('div', { class: 'person-cell__text' },
            h('span', { class: 'person-cell__name', text: name || '' }),
            sub ? h('span', { class: 'person-cell__sub', text: sub }) : null));
}

/** Inline person value for detail panels: avatar + name. */
export function personInline(name, avatarUrl, size = 'sm') {
    return h('span', { class: 'person-inline' }, createAvatar({ src: avatarUrl, name: name || '', size }), h('span', { text: name || '' }));
}

/** Global capture listener so PHP-rendered avatars (<?= renderAvatar(...) ?>) hide failed images and keep the silhouette. */
let fallbacksBound = false;
export function initAvatarFallbacks() {
    if (fallbacksBound || typeof document === 'undefined') { return; }
    fallbacksBound = true;
    document.addEventListener('error', (event) => {
        const target = event.target;
        if (target instanceof HTMLImageElement && target.classList.contains('avatar__img')) {
            target.hidden = true;
            target.classList.add('is-failed');
            const wrap = target.closest('.avatar');
            if (wrap) { wrap.classList.add('avatar--fallback'); }
        }
    }, true);
}
