/* Safe DOM builder: text is always set via text nodes, never parsed as HTML. */
export function h(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
        if (v === null || v === undefined || v === false) { return; }
        if (k === 'class') { n.className = v; }
        else if (k === 'text') { n.textContent = v; }
        else if (k === 'dataset') { Object.assign(n.dataset, v); }
        else if (k.startsWith('on') && typeof v === 'function') { n.addEventListener(k.slice(2), v); }
        else { n.setAttribute(k, v === true ? '' : String(v)); }
    });
    append(n, kids);
    return n;
}

export function append(node, kids) {
    kids.flat(Infinity).forEach((k) => {
        if (k === null || k === undefined || k === false) { return; }
        node.append(k.nodeType ? k : document.createTextNode(String(k)));
    });
    return node;
}

let uid = 0;
export const nextId = (prefix) => prefix + '-' + (++uid);
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
