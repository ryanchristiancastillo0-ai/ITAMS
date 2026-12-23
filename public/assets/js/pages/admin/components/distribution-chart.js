import { h } from '../../../core/dom.js';

/** Horizontal stacked bars (assigned / available / on hold or repair) in the existing dashboard chart style. rows: [{ name, total, assigned, available, other }] */
export function distributionChart(rows, label) {
    if (!rows.length) { return h('p', { class: 'panel-body page-note', text: 'No equipment recorded yet.' }); }
    const max = Math.max(1, ...rows.map((r) => r.total));
    const step = max <= 20 ? 5 : max <= 50 ? 10 : 20;
    const axisMax = Math.ceil(max / step) * step;
    const ticks = []; for (let t = 0; t <= axisMax; t += step) { ticks.push(t); }
    const seg = (cls, n, name, text) => (n ? h('span', { class: 'cbar__seg ' + cls, style: 'width:' + Math.round((n / axisMax) * 10000) / 100 + '%', title: name + ' · ' + text + ': ' + n }) : null);
    return h('div', {},
        h('ul', { class: 'legend', 'aria-hidden': 'true' }, h('li', {}, h('span', { class: 'legend__swatch sw-assigned' }), 'Assigned'), h('li', {}, h('span', { class: 'legend__swatch sw-available' }), 'Available'), h('li', {}, h('span', { class: 'legend__swatch sw-other' }), 'On hold / under repair')),
        h('div', { class: 'chart', role: 'group', 'aria-label': label },
            h('div', { class: 'chart__grid', 'aria-hidden': 'true' }, ticks.map((t) => h('span', { class: 'chart__line', style: 'left:' + Math.round((t / axisMax) * 10000) / 100 + '%' }, h('span', { class: 'chart__tick', text: String(t) })))),
            h('ul', { class: 'chart__rows' }, rows.map((r) => h('li', { class: 'cbar', 'aria-label': r.name + ': ' + r.total + ' assets, ' + r.assigned + ' assigned, ' + r.available + ' available, ' + r.other + ' on hold or under repair' },
                h('span', { class: 'cbar__name', text: r.name }),
                h('span', { class: 'cbar__track' }, seg('sw-assigned', r.assigned, r.name, 'Assigned'), seg('sw-available', r.available, r.name, 'Available'), seg('sw-other', r.other, r.name, 'On hold / under repair')),
                h('span', { class: 'cbar__total', text: String(r.total) }))))));
}
