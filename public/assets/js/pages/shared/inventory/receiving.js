import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { confirmDialog } from '../../../core/modal.js';
import { toast } from '../../../core/toast.js';
import { badge, fmtDate, fmtPeso } from '../../../core/ui.js';
import { setHeaderActions, rowActions, viewAction, can } from '../../../core/page.js';
import { listReceipts, receiptFacets, listDrafts, deleteDraft, archiveReceipt } from '../../../services/receivingService.js';
import { maskedHref, maskId } from '../../../core/idMask.js';
import { TODAY } from '../../../mock/seed.js';

const when = (iso) => new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });

export async function mount(root, { ctx }) {
    const [rows, facets] = await Promise.all([listReceipts(), receiptFacets()]);
    const canArchive = can(ctx, 'inventory.archive');
    const draftsBox = root.querySelector('[data-slot="drafts"]');

    async function paintDrafts() {
        const drafts = await listDrafts();
        draftsBox.hidden = drafts.length === 0;
        draftsBox.replaceChildren(h('div', { class: 'panel__head' }, h('h2', { class: 'panel__title', text: 'Unfinished receipts' }), h('span', { class: 'panel__meta', text: drafts.length + ' saved' })),
            h('ul', { class: 'draft-list' }, drafts.map((d) => h('li', { class: 'draft-list__item' },
                h('div', {}, h('div', { class: 'strong', text: d.supplier + ' · ' + d.deliveryNo }), h('div', { class: 'cell-stack__sub', text: d.items + ' item' + (d.items === 1 ? '' : 's') + ' · step ' + d.step + ' of 5 · saved ' + when(d.updatedAt) })),
                h('div', { class: 'row-actions' },
                    h('a', { class: 'row-action', href: '/inventory/receiving/new?draft=' + encodeURIComponent(maskId(d.id)), text: 'Continue' }),
                    h('button', { type: 'button', class: 'row-action row-action--danger', text: 'Discard', onclick: async () => {
                        if (!(await confirmDialog({ title: 'Discard this draft?', message: 'The saved entries for ' + d.deliveryNo + ' will be removed. This cannot be undone.', confirmLabel: 'Discard draft', tone: 'danger' }))) { return; }
                        try { await deleteDraft(d.id); await paintDrafts(); toast('Draft discarded.'); } catch (e) { toast('The draft could not be discarded.', 'danger'); }
                    } }))))));
    }
    await paintDrafts();

    async function refresh() { table.setRows(await listReceipts()); }

    async function toggleArchive(r) {
        const next = !r.archived;
        const ok = await confirmDialog({
            title: (next ? 'Archive ' : 'Restore ') + r.id + '?',
            message: next
                ? 'This disables the receipt record without deleting it. Its generated assets, stock balances and history stay untouched. You can restore it later.'
                : 'This receipt record will be active again in the receiving history.',
            confirmLabel: next ? 'Archive receipt' : 'Restore receipt',
            tone: next ? 'danger' : 'primary',
        });
        if (!ok) { return; }
        try {
            await archiveReceipt(r.id, next);
            await refresh();
            toast(next ? 'Receipt archived. The record was kept.' : 'Receipt restored.');
        } catch (e) { toast(e.message, 'danger'); }
    }

    const columns = [
        { key: 'id', label: 'Receipt', value: (r) => r.id, className: 'nowrap', render: (r) => h('a', { class: 'mono row-link', href: maskedHref('/inventory/receiving', r.id), text: r.id }) },
        { key: 'date', label: 'Date', value: (r) => r.date + r.id, className: 'nowrap', render: (r) => fmtDate(r.date), csvValue: (r) => r.date },
        { key: 'supplier', label: 'Supplier', value: (r) => r.supplier, render: (r) => h('span', { class: 'cell-stack' }, h('span', { class: 'strong', text: r.supplier }), h('span', { class: 'cell-stack__sub', text: r.poRef + ' · ' + r.deliveryNo })) },
        { key: 'poRef', label: 'PO reference', value: (r) => r.poRef, hidden: true },
        { key: 'deliveryNo', label: 'Delivery number', value: (r) => r.deliveryNo, hidden: true },
        { key: 'location', label: 'Location', value: (r) => r.location },
        { key: 'received', label: 'Received', value: (r) => r.received, className: 'nowrap num' },
        { key: 'accepted', label: 'Accepted', value: (r) => r.accepted, className: 'nowrap num', render: (r) => h('strong', { text: String(r.accepted) }) },
        { key: 'rejected', label: 'Rejected', value: (r) => r.rejected, className: 'nowrap num' },
        { key: 'missing', label: 'Missing', value: (r) => r.missing, className: 'nowrap num' },
        { key: 'value', label: 'Accepted value', value: (r) => r.value, className: 'nowrap num', render: (r) => fmtPeso(r.value), csvValue: (r) => r.value.toFixed(2) },
        {
            key: 'issues', label: 'Outcome', value: (r) => (r.archived ? 'Archived' : r.issues), className: 'nowrap',
            render: (r) => h('span', { class: 'act-group' },
                badge(r.issues === 'Complete' ? 'Completed' : 'Pending', r.issues === 'Complete' ? 'success' : 'warning'),
                r.archived ? badge('Archived', 'neutral') : null),
        },
        {
            key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
            render: (r) => {
                const items = [viewAction(maskedHref('/inventory/receiving', r.id), 'View Receipt', 'Open the full record of this receipt.')];
                if (canArchive) {
                    items.push(r.archived
                        ? { label: 'Restore', title: 'Restore Receipt', desc: 'Make this receipt record active again. Nothing was deleted.', onClick: () => toggleArchive(r) }
                        : { label: 'Archive', danger: true, title: 'Archive Receipt', desc: 'Disable this receipt record without deleting it. Generated assets and stock history stay untouched.', onClick: () => toggleArchive(r) });
                }
                return rowActions(items, r.id);
            },
        },
    ];

    const table = dataTable({
        entity: 'receipts', selection: { id: (r) => r.id, singular: 'receipt', describe: (r) => r.id + ' · ' + r.supplier }, rows, csvName: `itams-receiving-history-${TODAY}.csv`, searchPlaceholder: 'Search receipt, supplier, PO, delivery…',
        searchText: (r) => [r.id, r.supplier, r.poRef, r.deliveryNo, r.location, r.receivedBy, r.archived ? 'Archived' : r.issues].join(' '), defaultSort: { key: 'date', dir: 'desc' }, pageSize: 10,
        filters: [
            { key: 'supplier', label: 'Supplier', options: facets.suppliers, get: (r) => r.supplier },
            { key: 'location', label: 'Location', options: facets.locations, get: (r) => r.location },
            { key: 'issues', label: 'Outcome', options: ['Complete', 'Has issues', 'Archived'], get: (r) => (r.archived ? 'Archived' : r.issues) },
        ],
        columns,
    });
    setHeaderActions(h('a', { class: 'btn btn-primary', href: '/inventory/receiving/new' }, icon('plus', 16), 'New receiving'));
    // The drafts box and history frame are rendered by app/Views/pages/shared/inventory/receiving/index.php.
    root.querySelector('[data-slot="table"]').append(table.el);
}
