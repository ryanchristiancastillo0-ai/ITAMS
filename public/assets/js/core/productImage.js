/*
 * Shared product image component for JavaScript-rendered UI (pairs with renderProductImage() in app/Core/helpers.php).
 * A local category illustration is always painted behind the photo, so null/empty/invalid/failed URLs never show a
 * broken icon, never request /null or /undefined and never change the container size.
 * Product images stay separate from employee avatars (rounded-square + contain vs. circular + cover).
 */
import { h } from './dom.js';
import { isValidImageUrl } from './image.js';
import { getState } from '../services/store.js';

export const PRODUCT_SIZES = { xs: 28, sm: 32, md: 40, lg: 48, xl: 64, '2xl': 96, detail: 180 };

/**
 * Local category illustration key. Mirrors product_placeholder_key() in app/Core/helpers.php.
 * `type` is an optional specification hint (e.g. a network device's "Device type").
 */
export function productPlaceholderKey(category, name = '', type = '') {
    const cat = String(category ?? '').trim().toLowerCase();
    const item = (String(name ?? '') + ' ' + String(type ?? '')).trim().toLowerCase();
    const has = (needle) => needle !== '' && item.includes(needle);
    // Category first (mirrors PHP): a printer with "Print type: Ink tank" stays a printer, and network devices split by type.
    if (cat.includes('laptop') || cat.includes('notebook')) { return 'laptop'; }
    if (cat.includes('desktop')) { return 'desktop'; }
    if (cat.includes('monitor')) { return 'monitor'; }
    if (cat.includes('printer')) { return 'printer'; }
    if (cat.includes('keyboard')) { return 'keyboard'; }
    if (cat.includes('mouse') || cat.includes('mice')) { return 'mouse'; }
    if (cat.includes('paper')) { return 'paper'; }
    if (cat.includes('cable')) { return 'cable'; }
    if (cat.includes('clean')) { return 'cleaning-supply'; }
    if (cat.includes('storage')) { return 'usb-drive'; }
    if (cat.includes('ink') || cat.includes('toner')) { return has('toner') ? 'toner' : 'ink'; }
    if (cat.includes('network')) {
        if (has('access point') || has('unifi')) { return 'access-point'; }
        if (has('switch')) { return 'network-switch'; }
        return 'router';
    }
    // No recognised category: product name / specification hints.
    if (has('toner')) { return 'toner'; }
    if (has('ink')) { return 'ink'; }
    if (has('laptop') || has('notebook') || has('thinkpad') || has('ideapad') || has('vivobook') || has('probook') || has('latitude') || has('aspire')) { return 'laptop'; }
    if (has('desktop') || has('optiplex') || has('prodesk') || has('thinkcentre')) { return 'desktop'; }
    if (has('monitor')) { return 'monitor'; }
    if (has('printer') || has('ecotank') || has('pixma')) { return 'printer'; }
    if (has('keyboard')) { return 'keyboard'; }
    if (has('mouse')) { return 'mouse'; }
    if (has('paper')) { return 'paper'; }
    if (has('cable')) { return 'cable'; }
    if (has('clean')) { return 'cleaning-supply'; }
    if (has('flash drive') || has('usb')) { return 'usb-drive'; }
    if (has('access point') || has('unifi')) { return 'access-point'; }
    if (has('switch')) { return 'network-switch'; }
    if (has('router')) { return 'router'; }
    return 'generic-product';
}

/** Create the shared product image element: createProductImage({ src, name, category, type, size: 'md', className, eager, decorative }). */
export function createProductImage({ src = null, name = '', category = '', type = '', size = 'md', className = '', eager = false, decorative = false } = {}) {
    const sizeKey = Object.prototype.hasOwnProperty.call(PRODUCT_SIZES, size) ? size : 'md';
    const px = PRODUCT_SIZES[sizeKey];
    const label = String(name ?? '').trim();
    const hidden = decorative || label === '';
    const url = isValidImageUrl(src) ? src.trim() : '';
    const key = productPlaceholderKey(category, label, type);
    const wrap = h('span', {
        class: 'product-image product-image--' + sizeKey + ' product-image--' + key
            + (url ? ' product-image--photo' : '') + (className ? ' ' + className : ''),
        role: hidden ? null : 'img',
        'aria-label': hidden ? null : label + ' product image',
        'aria-hidden': hidden ? 'true' : null,
    });
    if (url) {
        const img = h('img', {
            class: 'product-image__img', src: url, alt: '', width: px, height: px,
            loading: eager ? 'eager' : 'lazy', decoding: 'async', referrerpolicy: 'no-referrer',
        });
        img.addEventListener('error', () => {
            img.hidden = true;
            img.classList.add('is-failed');
            wrap.classList.add('product-image--fallback');
        }, { once: true });
        wrap.append(img);
    }
    return wrap;
}

function productById(productId) {
    try { return (getState().products || []).find((p) => p && p.id === productId) || null; } catch (e) { return null; }
}

function categoryName(product) {
    try { return ((getState().categories || []).find((c) => c && c.id === product.categoryId) || {}).name || ''; } catch (e) { return ''; }
}

/** Specification hints that distinguish device kinds inside a shared category (e.g. Network Devices). */
function specHint(product) {
    const specs = product && product.specs && typeof product.specs === 'object' ? product.specs : {};
    return [specs['Device type'], specs['Print type'], specs['Type']].filter((v) => typeof v === 'string').join(' ');
}

/** Product image for a loaded product record (catalog product, enriched with imageUrl by the reference snapshot). */
export function productImageForProduct(product, { size = 'md', className = '', eager = false } = {}) {
    if (!product) { return createProductImage({ size, className }); }
    return createProductImage({ src: product.imageUrl, name: product.name, category: categoryName(product), type: specHint(product), size, className, eager });
}

/** Product image for a catalog product id (image URL, category and fallback resolved from the loaded reference data). */
export function productImageFor(productId, opts = {}) {
    return productImageForProduct(productById(productId), opts);
}

/** Product image for an individual asset tag; the asset inherits its product model's image. */
export function productImageForAsset(assetTag, opts = {}) {
    try {
        const asset = (getState().assets || []).find((a) => a && a.id === assetTag);
        return asset ? productImageFor(asset.productId, opts) : createProductImage(opts);
    } catch (e) { return createProductImage(opts); }
}

/** Horizontal identity cell: product image + name + secondary line (product and asset tables). */
export function productCell(name, sub, { productId = null, assetTag = null, size = 'md', href = '', mainClass = 'strong' } = {}) {
    const img = productId ? productImageFor(productId, { size }) : assetTag ? productImageForAsset(assetTag, { size }) : createProductImage({ size });
    const main = href
        ? h('a', { class: 'row-link ' + mainClass, href, text: String(name ?? '') })
        : h('span', { class: mainClass, text: String(name ?? '') });
    return h('span', { class: 'product-cell' }, img,
        h('span', { class: 'cell-stack' }, main, sub ? h('span', { class: 'cell-stack__sub', text: String(sub) }) : null));
}

/** Global capture listener so PHP-rendered product images (<?= renderProductImage(...) ?>) hide failed images and keep the illustration. */
let fallbacksBound = false;
export function initProductImageFallbacks() {
    if (fallbacksBound || typeof document === 'undefined') { return; }
    fallbacksBound = true;
    document.addEventListener('error', (event) => {
        const target = event.target;
        if (target instanceof HTMLImageElement && target.classList.contains('product-image__img')) {
            target.hidden = true;
            target.classList.add('is-failed');
            const wrap = target.closest('.product-image');
            if (wrap) { wrap.classList.add('product-image--fallback'); }
        }
    }, true);
}
