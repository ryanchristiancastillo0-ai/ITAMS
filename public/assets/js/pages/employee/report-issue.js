import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dataTable } from '../../core/dataTable.js';
import { toast } from '../../core/toast.js';
import { badge, fmtDate } from '../../core/ui.js';
import { setHeaderActions } from '../../core/page.js';
import { myIssues } from '../../services/selfService.js';
import { stack } from '../shared/components/ui-parts.js';
import { openIssueReport } from './components/employee-dialogs.js';
import { TODAY } from '../../mock/seed.js';

export async function mount(root) {
    const table = dataTable({
        entity: 'reported issues', rows: await myIssues(), csvName: `my-issues-${TODAY}.csv`, searchPlaceholder: 'Search my issues…', searchText: (r) => [r.id, r.equipment, r.tag, r.type, r.description].join(' '), defaultSort: { key: 'at', dir: 'desc' }, pageSize: 10,
        filters: [{ key: 'status', label: 'Status', options: ['Open', 'In Progress', 'Resolved', 'Closed'], get: (r) => r.status }],
        columns: [
            { key: 'id', label: 'Report', value: (r) => r.id, className: 'nowrap', render: (r) => h('span', { class: 'mono', text: r.id }) },
            { key: 'item', label: 'Equipment', value: (r) => r.equipment, render: (r) => stack(r.equipment, r.tag) },
            { key: 'type', label: 'Issue', value: (r) => r.type, render: (r) => stack(r.type, r.description) },
            { key: 'at', label: 'Reported', value: (r) => r.reportedAt + r.id, className: 'nowrap', render: (r) => fmtDate(r.reportedAt), csvValue: (r) => r.reportedAt },
            { key: 'status', label: 'Status', value: (r) => r.status, className: 'nowrap', render: (r) => h('span', { class: 'cell-stack' }, badge(r.status), h('span', { class: 'cell-stack__sub', text: r.resolution || r.support })) },
        ],
    });
    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
        try { const out = await openIssueReport(); if (out !== null) { table.setRows(await myIssues()); toast('Issue reported. IT will review it.'); } } catch (e) { toast(e.message, 'danger'); }
    } }, icon('plus', 16), 'Report an issue'));
    // The kpi strip and table frame are rendered by app/Views/pages/employee/report-issue/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
