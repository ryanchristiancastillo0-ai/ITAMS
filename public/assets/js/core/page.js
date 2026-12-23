import { h } from './dom.js';

/** Put page-level action buttons into the PHP-rendered page heading. */
export function setHeaderActions(...nodes) {
    const heading = document.querySelector('.page-heading');
    if (!heading) { return; }
    let box = heading.querySelector('.page-heading__actions');
    if (!box) { box = h('div', { class: 'page-heading__actions' }); heading.append(box); }
    box.replaceChildren(...nodes.filter(Boolean));
}

export const isAdmin = (ctx) => ctx.role === 'admin';
/** Does the signed-in role hold this capability? (ctx.caps comes from config/permissions.php.) */
export const can = (ctx, cap) => Array.isArray(ctx.caps) && ctx.caps.includes(cap);

/** Record-level table actions (icon buttons + tooltips + More menu). Implemented in core/rowActions.js; re-exported for the pages. */
export { rowActions, viewAction } from './rowActions.js';
