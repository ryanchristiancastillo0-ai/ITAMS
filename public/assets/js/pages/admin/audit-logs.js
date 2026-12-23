/* Audit logs: a read-only record of who did what. Nothing on this page can edit or delete an entry. */
import { h } from '../../core/dom.js';
import { dataTable } from '../../core/dataTable.js';
import { openModal } from '../../core/modal.js';
import { rowActions } from '../../core/page.js';
import { listAudit, auditFacets } from '../../services/auditService.js';
import { when } from '../shared/components/ui-parts.js';
import { TODAY } from '../../mock/seed.js';
import { maskId, resolveRecord } from '../../core/idMask.js';

const bi = (name) => h('i', { class: 'bi bi-' + name, 'aria-hidden': 'true' });
const textOf = (v) => (v === null || v === undefined || v === ''
    ? '—'
    : typeof v === 'object'
        ? (Array.isArray(v) ? v.map(textOf).join(', ') : Object.entries(v).map(([k, x]) => k + ': ' + textOf(x)).join('\n'))
        : String(v));
const metaItem = (label, value, glyph) => h('div', { class: 'audit-meta__item' },
    h('dt', { class: 'audit-meta__label' }, bi(glyph), label),
    h('dd', { class: 'audit-meta__value' }, value === null || value === undefined || value === '' ? h('span', { class: 'audit-empty', text: '—' }) : value));
const changeBody = (value, emptyText) => {
    if (value === null || value === undefined || value === '') {
        return h('span', { class: 'audit-change__empty' }, bi('dash-circle'), emptyText);
    }
    if (typeof value === 'object' && !Array.isArray(value)) {
        const entries = Object.entries(value);
        if (!entries.length) { return h('span', { class: 'audit-change__empty' }, bi('dash-circle'), emptyText); }
        return h('dl', { class: 'audit-change__pairs' }, entries.flatMap(([k, x]) => [h('dt', { text: k }), h('dd', { text: textOf(x) })]));
    }
    return h('div', { class: 'audit-change__value', text: textOf(value) });
};
const changeCard = (title, value, tone, glyph, emptyText) => h('section', { class: 'audit-change audit-change--' + tone },
    h('div', { class: 'audit-change__head' }, bi(glyph), h('h4', { class: 'audit-change__title', text: title })),
    h('div', { class: 'audit-change__body' }, changeBody(value, emptyText)));

export async function mount(root) {
    const [all, facets] = await Promise.all([listAudit(), auditFacets()]);
    let from = '', to = '';
    const inRange = () => all.filter((r) => (!from || r.date >= from) && (!to || r.date <= to));

    // Deep link: /admin/system/audit-logs?view=<maskedId> opens the matching entry modal (masked, not the raw ID).
    const VIEW_KEY = 'view';
    const viewParam = () => new URLSearchParams(location.search).get(VIEW_KEY);
    const setViewParam = (id) => {
        const u = new URL(location.href);
        if (id) { u.searchParams.set(VIEW_KEY, maskId(id)); } else { u.searchParams.delete(VIEW_KEY); }
        history.replaceState(null, '', u.pathname + u.search + u.hash);
    };
    const openAuditDetails = async (r) => {
        setViewParam(r.id);
        const close = h('button', { type: 'button', class: 'btn btn-light btn-icon' }, bi('x-lg'), 'Close');
        const m = openModal({
            title: r.action, size: 'md', icon: 'journal-text', actions: [close],
            body: h('div', { class: 'audit-modal' },
                h('dl', { class: 'audit-meta' },
                    metaItem('Entry', h('span', { class: 'mono', text: r.id }), 'hash'),
                    metaItem('When', when(r.at), 'calendar3'),
                    metaItem('User', r.actor + (r.role ? ' · ' + r.role : ''), 'person'),
                    metaItem('Module', r.module, 'boxes'),
                    metaItem('Record', r.record || null, 'file-earmark-text'),
                    metaItem('Reason', r.reason || null, 'chat-left-text')),
                h('section', { class: 'audit-section', 'aria-label': 'Changes' },
                    h('div', { class: 'audit-section__head' }, bi('arrow-left-right'), h('h3', { class: 'audit-section__title', text: 'Changes' })),
                    h('div', { class: 'audit-changes' },
                        changeCard('Before', r.before, 'before', 'dash-circle', 'No previous values'),
                        changeCard('After', r.after, 'after', 'check2-circle', 'No values recorded')))),
        });
        close.addEventListener('click', () => m.close(null));
        await m.closed;
        if (viewParam() === maskId(r.id)) { setViewParam(null); }
    };

    const table = dataTable({
        entity: 'audit entries', selection: { id: (r) => r.id, singular: 'audit entry', describe: (r) => r.id + ' · ' + r.action }, rows: all, csvName: `itams-audit-${TODAY}.csv`, searchPlaceholder: 'Search user, action or record…', searchText: (r) => [r.id, r.actor, r.action, r.module, r.record, r.reason].join(' '),
        defaultSort: { key: 'at', dir: 'desc' }, pageSize: 15,
        filters: [{ key: 'actor', label: 'User', options: facets.actors, get: (r) => r.actor }, { key: 'module', label: 'Module', options: facets.modules, get: (r) => r.module }, { key: 'action', label: 'Action', options: facets.actions, get: (r) => r.action }],
        columns: [
            { key: 'at', label: 'When', value: (r) => r.at + r.id, className: 'nowrap', render: (r) => when(r.at), csvValue: (r) => r.at },
            { key: 'actor', label: 'User', value: (r) => r.actor, className: 'nowrap', render: (r) => h('span', { class: 'cell-stack' }, h('span', { class: 'strong', text: r.actor }), h('span', { class: 'cell-stack__sub', text: r.role })) },
            { key: 'module', label: 'Module', value: (r) => r.module, className: 'nowrap' },
            { key: 'action', label: 'Action', value: (r) => r.action },
            { key: 'record', label: 'Record', value: (r) => r.record },
            { key: 'id', label: 'Entry', value: (r) => r.id, className: 'nowrap', render: (r) => rowActions([{ label: 'Details', title: 'View Entry Details', desc: 'See who made this change and the values before and after.', onClick: () => openAuditDetails(r) }], r.id) },
        ],
    });
    const apply = () => table.setRows(inRange());
    // The date-range controls and table frame are rendered by app/Views/pages/admin/audit-logs/index.php.
    const fromInput = root.querySelector('#aud-from'), toInput = root.querySelector('#aud-to');
    [fromInput, toInput].forEach((i) => { i.max = TODAY; });
    fromInput.addEventListener('change', (e) => { from = e.target.value; apply(); });
    toInput.addEventListener('change', (e) => { to = e.target.value; apply(); });
    root.querySelector('[data-slot="table"]').append(table.el);

    // Open a deep-linked audit entry (?view=<maskedId>) if present.
    const viewed = resolveRecord(all, viewParam(), 'id');
    if (viewed) { openAuditDetails(viewed); }
}
