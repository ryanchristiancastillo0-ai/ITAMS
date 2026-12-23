/*
 * Record-level actions for table rows: compact icon buttons with tooltips, and a "More actions" menu when a row has many.
 *
 *   rowActions(items, subject?)   items: [{ label, onClick | href, danger?, title?, desc?, icon?, tone? }]
 *     label    short action name; also picks the default icon/tone from ACTIONS below and is printed on narrow (card) layouts
 *     title    tooltip heading and accessible name, e.g. "Edit Asset" (defaults to label)
 *     desc     one sentence saying exactly what the action does
 *     subject  the record the buttons belong to (e.g. "TR-0012"); appended to the accessible name so a screen-reader list of
 *              identical buttons stays distinguishable
 *   With more than MAX_INLINE items, the first INLINE_WHEN_MANY ordinary actions stay visible and the rest (destructive last,
 *   behind a divider) move into the menu. Handlers are attached to the real button/menu item, so a click on the SVG still works.
 */
import { h } from './dom.js';
import { icon } from './icons.js';
import { openMenu } from './actionMenu.js';
import './tooltip.js';

const MAX_INLINE = 3, INLINE_WHEN_MANY = 2;

/** Default icon + tone per action label. Tones: neutral | primary | success | danger | warning. */
const ACTIONS = {
    'View': ['eye', 'neutral'], 'Details': ['eye', 'neutral'],
    'Open checklist': ['external-link', 'neutral'], 'Clearance': ['external-link', 'neutral'],
    'Edit': ['pencil', 'primary'], 'Update': ['pencil', 'primary'],
    'Archive': ['archive', 'danger'], 'Restore': ['arrow-counterclockwise', 'success'],
    'Remove': ['trash', 'danger'],
    'Approve': ['circle-check', 'success'], 'Reject': ['circle-x', 'danger'],
    'Activate': ['circle-check', 'success'], 'Reactivate': ['circle-check', 'success'], 'Deactivate': ['circle-slash', 'danger'],
    'Cancel': ['x', 'danger'], 'Cancel request': ['x', 'danger'],
    'Return': ['returns', 'neutral'], 'Request return': ['returns', 'neutral'],
    'Transfer': ['transfers', 'neutral'],
    'Receive': ['download', 'neutral'], 'Issue': ['upload', 'neutral'],
    'Assign': ['user-plus', 'neutral'], 'Change role': ['shield', 'neutral'],
    'Repair': ['wrench', 'warning'],
    'Resolve': ['circle-check', 'success'], 'Complete': ['circle-check', 'success'], 'Fulfil': ['circle-check', 'success'],
    'Confirm receipt': ['circle-check', 'success'], 'Complete handover': ['circle-check', 'success'], 'Acknowledge': ['check', 'neutral'],
    'Extend': ['calendar-plus', 'neutral'], 'File claim': ['file-plus', 'neutral'],
    'Begin': ['play', 'primary'], 'Start clearance': ['clipboard-check', 'primary'],
};

function normalize(item) {
    const [defIcon, defTone] = ACTIONS[item.label] || ['circle-check', 'neutral'];
    return { ...item, icon: item.icon || defIcon, tone: item.tone || (item.danger ? 'danger' : defTone), title: item.title || item.label };
}

function actionButton(i, subject) {
    const name = subject ? i.title + ': ' + subject : i.title;
    return h(i.href ? 'a' : 'button', { class: 'act act--' + i.tone, ...(i.href ? { href: i.href } : { type: 'button' }), 'aria-label': name, 'data-tt-title': i.title, 'data-tt-desc': i.desc, onclick: i.onClick },
        icon(i.icon, 16), h('span', { class: 'act__text', text: i.label }));
}

export function rowActions(items, subject = '') {
    const list = items.filter(Boolean).map(normalize);
    if (!list.length) { return ''; }
    let inline = list, more = [];
    if (list.length > MAX_INLINE) {
        const ordinary = list.filter((i) => i.tone !== 'danger'), danger = list.filter((i) => i.tone === 'danger');
        inline = ordinary.slice(0, INLINE_WHEN_MANY);
        more = [...ordinary.slice(INLINE_WHEN_MANY), ...danger];
    }
    const group = h('span', { class: 'act-group', role: 'group', 'aria-label': subject ? 'Actions for ' + subject : 'Actions' }, inline.map((i) => actionButton(i, subject)));
    if (more.length) {
        const trigger = h('button', { type: 'button', class: 'act act--neutral', 'aria-label': subject ? 'More actions: ' + subject : 'More actions', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
            'data-tt-title': 'More Actions', 'data-tt-desc': 'Show the other actions available for this record.', onclick: () => openMenu(trigger, more) },
            icon('more', 16), h('span', { class: 'act__text', text: 'More' }));
        group.append(trigger);
    }
    return group;
}

/** The standard "open this record" action for finished/closed rows. */
export const viewAction = (href, title, desc) => ({ label: 'View', href, title, desc });
