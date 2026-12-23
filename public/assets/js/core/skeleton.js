/*
 * Skeleton builders for regions that load after the page is shown (page-level placeholders are in app/Views/components/skeleton.php).
 * Every builder returns one aria-hidden root with class sk-delay, so it stays invisible for the first 200ms: fast responses replace it
 * before it is ever seen. Shapes mirror the real content; none of them contain fake data.
 */
import { h } from './dom.js';

const bar = (kind, w, extra = '') => h('span', { class: `sk sk--${kind}${w ? ' sk-w-' + w : ''}${extra ? ' ' + extra : ''}` });
const root = (cls, ...kids) => h('div', { class: 'sk-delay ' + cls, 'aria-hidden': 'true' }, ...kids);
const pick = (list, i) => list[i % list.length];

export const sk = {
    text: (w = 60) => bar('text', w),
    heading: (w = 40) => bar('heading', w),
    avatar: (size = 40) => h('span', { class: 'sk sk--circle', style: `width:${size}px;height:${size}px` }),
    pill: (w = 70) => bar('pill', w),
    input: () => bar('input', 100),

    /** Statistic cards: title, icon, value and supporting line (same shape as the kpi strip). */
    stats: (n = 4) => root('sk-grid sk-grid--4', ...Array.from({ length: n }, () =>
        h('div', { class: 'sk-panel sk-kpi' }, h('div', { class: 'sk-kpi__top' }, bar('text', 40), bar('icon')), bar('heading', 30), bar('text', 60)))),

    /** A chart area of the right size, with no invented data. */
    chart: (height = 220) => root('', h('div', { class: 'sk sk--chart', style: `height:${height}px` })),

    /** Table body rows for an existing table (its real headers stay visible). Pass the column count of the real table. */
    rows: ({ columns, rows = 6, checkbox = false, actions = false }) => Array.from({ length: rows }, (_, r) => h('tr', { class: 'sk-delay', 'aria-hidden': 'true', inert: '' },
        checkbox ? h('td', {}, bar('check')) : null,
        Array.from({ length: columns }, (_, c) => h('td', {}, c === columns - 1 && !actions ? bar('pill', 70) : bar('text', pick([70, 55, 80, 60], r + c)))),
        actions ? h('td', {}, h('div', { class: 'sk-row', style: 'justify-content:flex-end' }, bar('icon', '', 'sk-sq-28'), bar('icon', '', 'sk-sq-28'))) : null)),

    list: (n = 5) => root('', ...Array.from({ length: n }, (_, i) => h('div', { class: 'sk-list__item' }, bar('circle', '', 'sk-sq-8'), bar('text', pick([70, 55, 80, 60, 45], i)), bar('text', 8, 'sk-push')))),

    /** Notification panel rows: round icon, title, description, timestamp. */
    notifications: (n = 4) => root('', ...Array.from({ length: n }, () => h('div', { class: 'sk-list__item', style: 'padding:12px 14px' },
        h('span', { class: 'sk sk--circle sk-sq-40' }), h('div', { class: 'sk-stack', style: 'flex:1' }, bar('text-lg', 70), bar('text', 80), bar('text', 30))))),

    /** Avatar + name lines, e.g. profile / account summary. */
    profile: () => root('sk-row', h('span', { class: 'sk sk--circle sk-sq-72' }), h('div', { class: 'sk-stack', style: 'flex:1' }, bar('title', 30), bar('text', 45), bar('text', 30))),

    /** Settings form: label + helper on the left, input on the right (stacks on narrow screens). */
    form: (rows = 4) => root('', ...Array.from({ length: rows }, () => h('div', { class: 'sk-form-row' }, h('div', { class: 'sk-stack' }, bar('text-lg', 60), bar('text', 80)), bar('input', 100, 'sk-max-420')))),

    /** Label/value pairs, e.g. detail panels. */
    details: (n = 5) => root('', ...Array.from({ length: n }, (_, i) => h('div', { class: 'sk-row', style: 'margin-bottom:14px' }, bar('text', 30), bar('text', pick([45, 60, 40, 55], i))))),

    /** A whole existing content card: title bar + body lines. */
    card: (lines = 4) => root('sk-panel', bar('title', 40, 'mb-3'), h('div', { class: 'sk-stack' }, ...Array.from({ length: lines }, (_, i) => bar('text', pick([80, 70, 80, 60], i))))),
};
