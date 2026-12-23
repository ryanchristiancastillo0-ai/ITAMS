/* Admin dashboard: organization-wide position, pending decisions and accountability. Management view; every number is computed from the shared records. */
import { h } from '../../core/dom.js';
import { fmtPeso, fmtDate, badge } from '../../core/ui.js';
import { adminDashboard } from '../../services/dashboardService.js';
import { when, fillKpis, fillPanel } from '../shared/components/ui-parts.js';
import { distributionChart } from './components/distribution-chart.js';
import { countList } from './components/count-list.js';

export async function mount(root, { ctx }) {
    const d = await adminDashboard();
    const k = d.kpis;
    let view = 'category';
    const chartBox = h('div');
    const paint = () => chartBox.replaceChildren(distributionChart(view === 'category' ? d.byCategory : d.byDepartment, 'Active assets by ' + view));
    const toggle = h('div', { class: 'seg-toggle', role: 'group', 'aria-label': 'Group assets by' }, ['category', 'department'].map((v) => h('button', {
        type: 'button', class: 'btn btn-light btn-sm', 'aria-pressed': String(v === view), text: 'By ' + v, onclick: (e) => { view = v; toggle.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); paint(); },
    })));
    paint();
    const money = (label, value, sub) => h('div', { class: 'stat-pair' }, h('span', {}, h('span', { text: label }), sub ? h('span', { class: 'toggle-row__sub', text: sub }) : null), h('span', { class: 'stat-pair__value', text: value }));

    // The summary cards and panel frames are rendered by app/Views/pages/admin/dashboard.php.
    fillKpis(root, {
        active: { value: k.active, sub: 'Across ' + k.departments + ' departments' },
        available: { value: k.available, sub: 'Ready to assign · ' + k.onHold + ' on hold' },
        assigned: { value: k.assigned, sub: 'Held by ' + k.holders + ' employees' },
        repair: { value: k.repair, sub: d.finance.openRepairs + ' open repair' + (d.finance.openRepairs === 1 ? '' : 's'), tone: k.repair ? 'warning' : '' },
    });
    fillPanel(root, 'distribution', h('div', {}, toggle, h('div', { class: 'panel-body' }, chartBox)));
    fillPanel(root, 'finance', h('div', {},
        money('Acquisition value (in service)', fmtPeso(d.finance.acquisition)),
        money('Repair spend, last 12 months', fmtPeso(d.finance.repairSpent12m)),
        money('Open repair estimates', fmtPeso(d.finance.repairOpenEstimate), d.finance.openRepairs + ' open')));
    fillPanel(root, 'activity', d.activity.length
        ? h('div', {}, h('ul', { class: 'queue' }, d.activity.map((a) => h('li', { class: 'queue__item' }, h('span', { class: 'queue__kind', text: a.module }), h('span', { class: 'queue__text' }, h('strong', { text: a.action }), ' · ' + a.record + ' · ' + a.actor), h('span', { class: 'panel__meta', text: when(a.at) })))),
            h('div', { class: 'panel-more' }, h('span', { text: 'Latest ' + d.activity.length + ' entries' }), h('a', { class: 'row-link', href: '/system/audit-logs', text: 'Open audit logs' })))
        : h('p', { class: 'page-note', text: 'Activity appears here as people work in the system.' }));
    fillPanel(root, 'decisions', countList(d.decisions));
    fillPanel(root, 'accountability', countList(d.accountability));
    fillPanel(root, 'status', h('div', {}, ...d.statusSummary.map((s) => h('div', { class: 'stat-pair' }, badge(s.status), h('span', { class: 'stat-pair__value', text: String(s.count) })))));
    const supplyTone = { 'In Stock': 'success', 'Low Stock': 'warning', 'Out of Stock': 'danger' };
    const restock = d.supplies.worst;
    const belowMin = d.supplies.counts.filter((c) => c.status !== 'In Stock').reduce((n, c) => n + c.count, 0);
    fillPanel(root, 'supplies', h('div', { class: 'supply-panel' },
        h('div', { class: 'supply-summary', role: 'group', 'aria-label': 'Stock levels' },
            ...d.supplies.counts.map((c) => h('div', { class: 'supply-summary__item supply-summary__item--' + (supplyTone[c.status] || 'neutral') },
                h('span', { class: 'supply-summary__count', text: String(c.count) }),
                h('span', { class: 'supply-summary__label', text: c.status })))),
        restock.length
            ? h('div', { class: 'supply-section' },
                h('div', { class: 'supply-section__head' },
                    h('h3', { class: 'supply-section__title', text: 'Needs restocking' }),
                    h('span', { class: 'supply-section__meta', text: belowMin + ' below minimum' })),
                h('ul', { class: 'supply' }, restock.map((w) => {
                    const out = w.status === 'Out of Stock';
                    const pct = w.min > 0 ? Math.max(0, Math.min(100, Math.round((w.qty / w.min) * 100))) : 0;
                    return h('li', { class: 'supply__row' + (out ? ' supply__row--out' : '') },
                        h('div', { class: 'supply__main' },
                            h('a', { class: 'supply__name row-link', href: '/inventory/supplies', text: w.name }),
                            h('span', { class: 'supply__meta', text: w.status })),
                        h('div', { class: 'supply__side' },
                            h('span', { class: 'supply__qty', text: String(w.qty) }),
                            h('span', { class: 'supply__min', text: 'of ' + w.min + ' min' })),
                        h('span', { class: 'supply__meter', 'aria-hidden': 'true' },
                            h('span', { class: 'supply__meter-fill', style: 'width:' + pct + '%' })));
                })),
                h('div', { class: 'panel-more' },
                    h('span', { text: belowMin > restock.length ? 'Showing ' + restock.length + ' of ' + belowMin : 'Sorted by lowest stock' }),
                    h('a', { class: 'row-link', href: '/inventory/supplies', text: 'Open supplies' })))
            : h('p', { class: 'supply-all-good', text: 'All consumables are at or above minimum stock.' })));
}
