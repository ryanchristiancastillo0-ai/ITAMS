import { badge } from '../../../../core/ui.js';
import {
    h, asArray, asObject, fmtNum, panelCard, kpiTile, inlineEmpty, icon,
} from '../analyticsUi.js';
import { getAnalyticsInsights } from '../../../../services/analyticsService.js';

export async function load(params) {
    return asObject(await getAnalyticsInsights(params));
}

const TONES = {
    danger: { label: 'Attention', badge: 'danger', glyph: 'exclamation-triangle' },
    warning: { label: 'Watch', badge: 'warning', glyph: 'exclamation-circle' },
    info: { label: 'Information', badge: 'indigo', glyph: 'info-circle' },
    success: { label: 'Healthy', badge: 'success', glyph: 'check2-circle' },
};

export function render(data) {
    const insights = asObject(data);
    const items = asArray(insights.items).filter((it) => it && typeof it === 'object');
    const root = h('div', { class: 'ana-stack' });

    const count = (tone) => items.filter((it) => (TONES[it.tone] ? it.tone : 'info') === tone).length;
    root.append(h('div', { class: 'ana-kpis' },
        kpiTile({ label: 'Attention items', value: count('danger'), unit: 'alerts', icon: 'exclamation-triangle', sub: 'Critical stock or recurring repair signals' }),
        kpiTile({ label: 'Watch items', value: count('warning'), unit: 'signals', icon: 'exclamation-circle', sub: 'Trends worth reviewing soon' }),
        kpiTile({ label: 'Information items', value: count('info'), unit: 'notes', icon: 'info-circle', sub: 'Context on changing operations' }),
        kpiTile({ label: 'Healthy signals', value: count('success'), unit: 'checks', icon: 'check2-circle', sub: 'No action detected for this check' })));

    if (!items.length) {
        root.append(panelCard({
            title: 'Operational insights',
            icon: 'lightbulb',
            sub: 'Rule-based signals generated from recorded ITAMS transactions.',
        }, inlineEmpty('No insights are available for the selected filters.', 'lightbulb')));
        return root;
    }

    const list = h('div', { class: 'ana-insights' }, items.map((item) => {
        const toneKey = TONES[item.tone] ? item.tone : 'info';
        const tone = TONES[toneKey];
        const link = typeof item.link === 'string' ? item.link : '';
        const showLink = link !== '' && link !== '/analytics';
        return h('article', { class: 'ana-insight ana-insight--' + toneKey },
            h('div', { class: 'ana-insight__head' },
                h('h3', { class: 'ana-insight__title' }, icon(tone.glyph), h('span', { text: String(item.title || 'Insight') })),
                badge(tone.label, tone.badge)),
            h('p', { class: 'ana-insight__message', text: String(item.message || '') }),
            h('div', { class: 'ana-insight__action' },
                h('span', { class: 'ana-insight__action-label', text: 'Recommended action' }),
                h('p', { class: 'ana-insight__action-text', text: String(item.action || '\u2014') })),
            h('div', { class: 'ana-insight__foot' },
                h('span', { class: 'ana-muted', text: showLink ? `Related workspace: ${link}` : 'Derived from the selected date range and current stock records.' }),
                showLink ? h('a', { class: 'btn btn-light btn-sm ana-insight__link', href: link },
                    h('span', { text: 'Open workspace' }), icon('arrow-up-right')) : null));
    }));

    root.append(panelCard({
        title: 'Operational insights',
        icon: 'lightbulb',
        sub: 'Rule-based signals generated from recorded ITAMS transactions using the active date filters.',
        meta: `${fmtNum(items.length)} item${items.length === 1 ? '' : 's'}`,
    }, list));

    return root;
}
