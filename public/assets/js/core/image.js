/* Shared image URL validation (mirrors image_url_is_valid() in app/Core/helpers.php).
 * Allowed: local absolute paths or HTTPS URLs; rejects javascript:/data:/empty/invalid values and /null, /undefined artefacts.
 * Used by the employee avatar component and the product image component; they stay separate components. */
export function isValidImageUrl(value, maxLength = 1000) {
    if (typeof value !== 'string') { return false; }
    const url = value.trim();
    if (url === '' || url.length > maxLength || /[\u0000-\u0020\u007f<>"']/.test(url)) { return false; }
    if (['/null', '/undefined', 'null', 'undefined'].includes(url.toLowerCase())) { return false; }
    if (url[0] === '/') {
        return !url.startsWith('//') && !url.includes('..') && /^\/[A-Za-z0-9._~!$&()*+,;=:@%/?#-]+$/.test(url);
    }
    if (!/^https:\/\//i.test(url)) { return false; }
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' && Boolean(parsed.hostname);
    } catch (e) { return false; }
}
