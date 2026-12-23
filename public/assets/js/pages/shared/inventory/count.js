import { go } from '../../../core/portal.js';
import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { formModal } from '../../../core/form.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction, can } from '../../../core/page.js';
import { listCounts, countFormData, startCount, cancelCount, archiveCount } from '../../../services/countService.js';
import { maskedHref } from '../../../core/idMask.js';
import { TODAY } from '../../../mock/seed.js';

const when = (iso) => new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
const TONE = { 'In Progress': 'indigo', 'In Review': 'warning', Completed: 'success', Cancelled: 'neutral' };

export async function mount(root, { ctx }) {
    const canPropose = can(ctx, 'inventory.adjust.propose');
    const canArchive = can(ctx, 'inventory.archive');
    const rows = await listCounts();

    async function refresh() { table.setRows(await listCounts()); }

    async function cancel(r) {
        const ok = await confirmDialog({ title: 'Cancel ' + r.id + '?', message: 'The recorded observations will be kept on the count but no adjustments will be proposed.', confirmLabel: 'Cancel count', tone: 'danger' });
        if (!ok) { return; }
        try { await cancelCount(r.id); await refresh(); toast('Count cancelled.'); } catch (e) { toast(e.message, 'danger'); }
    }

    async function toggleArchive(r) {
        const next = !r.archived;
        const ok = await confirmDialog({
            title: (next ? 'Archive ' : 'Restore ') + r.id + '?',
            message: next
                ? 'This disables the physical count record without deleting it. Its observations and decisions stay intact. You can restore it later.'
                : 'This physical count record will be active again in the list.',
            confirmLabel: next ? 'Archive count' : 'Restore count',
            tone: next ? 'danger' : 'primary',
        });
        if (!ok) { return; }
        try {
            await archiveCount(r.id, next);
            await refresh();
            toast(next ? 'Count archived. The record was kept.' : 'Count restored.');
        } catch (e) { toast(e.message, 'danger'); }
    }

    const columns = [
        { key: 'id', label: 'Count', value: (r) => r.id, className: 'nowrap', render: (r) => h('a', { class: 'mono row-link', href: maskedHref('/inventory/count', r.id), text: r.id }) },
        { key: 'location', label: 'Location', value: (r) => r.location, render: (r) => h('span', { class: 'strong', text: r.location }) },
        { key: 'startedAt', label: 'Started', value: (r) => r.startedAt, className: 'nowrap', render: (r) => when(r.startedAt), csvValue: (r) => r.startedAt },
        { key: 'startedBy', label: 'Started by', value: (r) => r.startedBy },
        { key: 'expected', label: 'Expected assets', value: (r) => r.expected, className: 'nowrap num' },
        { key: 'observed', label: 'Observed', value: (r) => r.observed, className: 'nowrap num' },
        { key: 'discrepancies', label: 'Discrepancies', value: (r) => r.discrepancies, className: 'nowrap num', render: (r) => r.discrepancies + (r.pending ? ' (' + r.pending + ' pending)' : '') },
        { key: 'status', label: 'Status', value: (r) => (r.archived ? 'Archived' : r.status), className: 'nowrap', render: (r) => (r.archived ? badge('Archived', 'neutral') : badge(r.status, TONE[r.status])) },
        {
            key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (r) => {
                const items = [viewAction(maskedHref('/inventory/count', r.id), 'View Count', 'Open the full record of this count.')];
                if (r.status === 'In Progress' && canPropose) {
                    items.push({ label: 'Edit', title: 'Edit Count', desc: 'Open the count checklist and continue recording observations.', href: maskedHref('/inventory/count', r.id) + '#assets' });
                    items.push({ label: 'Cancel', danger: true, title: 'Cancel Count', desc: 'Stop this count. Recorded observations are kept but no adjustments are proposed.', onClick: () => cancel(r) });
                }
                if (canArchive && r.status !== 'In Progress') {
                    items.push(r.archived
                        ? { label: 'Restore', title: 'Restore Count', desc: 'Make this physical count record active again.', onClick: () => toggleArchive(r) }
                        : { label: 'Archive', danger: true, title: 'Archive Count', desc: 'Disable this count record without deleting it. Observations and decisions stay intact.', onClick: () => toggleArchive(r) });
                }
                return rowActions(items, r.id);
            },
        },
    ];

    const table = dataTable({
        entity: 'counts', selection: { id: (r) => r.id, singular: 'count', describe: (r) => r.id + ' · ' + r.location }, rows, csvName: `itams-physical-counts-${TODAY}.csv`, searchPlaceholder: 'Search count, location, person…',
        searchText: (r) => [r.id, r.location, r.startedBy, r.archived ? 'Archived' : r.status].join(' '), defaultSort: { key: 'startedAt', dir: 'desc' }, pageSize: 10,
        filters: [
            { key: 'status', label: 'Status', options: ['In Progress', 'In Review', 'Completed', 'Cancelled', 'Archived'], get: (r) => (r.archived ? 'Archived' : r.status) },
            { key: 'location', label: 'Location', options: [...new Set(rows.map((r) => r.location))], get: (r) => r.location },
        ],
        columns,
        emptyTitle: 'No counts yet', emptyText: 'Start a count to compare what is on the shelf with what the system expects.',
    });

    async function openStart() {
        const locs = await countFormData();
        const f = formModal({
            title: 'Start physical count', submitLabel: 'Start count', size: 'sm',
            intro: 'The system takes a snapshot of what is expected at the location. Nothing changes until an administrator approves the differences.',
            fields: [{
                name: 'locationId', label: 'Location to count', type: 'select', required: true, value: '',
                options: [{ value: '', label: 'Select a location' }, ...locs.map((l) => ({ value: l.id, label: l.name + ' (' + l.assets + ' assets, ' + l.supplies + ' supply lines)' + (l.busy ? ' · count open' : '') }))],
            }],
            onSubmit: async (v) => startCount(v.locationId),
        });
        const id = await f.result;
        if (id) { toast('Count ' + id + ' started.'); go(maskedHref('/inventory/count', id)); }
    }
    setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: openStart }, icon('plus', 16), 'Start count'));
    // The kpi strip and table frame are rendered by app/Views/pages/shared/inventory/count/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
