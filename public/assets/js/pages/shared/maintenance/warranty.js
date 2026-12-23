import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { dataTable } from '../../../core/dataTable.js';
import { tabs } from '../../../core/tabs.js';
import { toast } from '../../../core/toast.js';
import { badge, emptyState, fmtDate, fmtPeso } from '../../../core/ui.js';
import { setHeaderActions, rowActions } from '../../../core/page.js';
import { listWarranty, warrantyFacets, warrantySummary, listClaims } from '../../../services/warrantyService.js';
import { openRepairForm, openExtendWarranty } from '../components/maintenance-dialogs.js';
import { kpiRow, stack, link, table as plainTable, cell, fillKpis, fillTabs } from '../components/ui-parts.js';
import { productImageForAsset } from '../../../core/productImage.js';
import { TODAY } from '../../../mock/seed.js';
import { maskedHref } from '../../../core/idMask.js';

export async function mount(root) {
    const [facets] = await Promise.all([warrantyFacets()]);
    async function render() {
        const [rows, sum, claims] = await Promise.all([listWarranty(), warrantySummary(), listClaims()]);
        const attempt = async (fn, message) => { try { const out = await fn(); if (out !== null) { toast(typeof message === 'function' ? message(out) : message); await render(); } } catch (e) { toast(e.message, 'danger'); } };
        const coverage = dataTable({
            entity: 'assets', rows, csvName: `itams-warranty-${TODAY}.csv`, searchPlaceholder: 'Search asset, serial, equipment, supplier…',
            searchText: (r) => [r.tag, r.equipment, r.serial, r.supplier, r.category].join(' '), defaultSort: { key: 'end', dir: 'asc' }, pageSize: 10,
            filters: [
                { key: 'state', label: 'Coverage', options: facets.states, get: (r) => r.state },
                { key: 'category', label: 'Category', options: facets.categories, get: (r) => r.category },
                { key: 'supplier', label: 'Supplier', options: facets.suppliers, get: (r) => r.supplier },
            ],
            columns: [
                { key: 'tag', label: 'Asset', value: (r) => r.tag, className: 'nowrap', render: (r) => h('span', { class: 'product-cell' }, productImageForAsset(r.tag, { size: 'md' }), h('span', { class: 'cell-stack' }, link(maskedHref('/inventory/assets', r.tag), r.tag), h('span', { class: 'cell-stack__sub', text: r.equipment }))) },
                { key: 'equipment', label: 'Equipment', value: (r) => r.equipment, hidden: true },
                { key: 'serial', label: 'Serial number', value: (r) => r.serial, hidden: true },
                { key: 'supplier', label: 'Supplier', value: (r) => r.supplier },
                { key: 'purchase', label: 'Purchased', value: (r) => r.purchaseDate, className: 'nowrap', render: (r) => fmtDate(r.purchaseDate), csvValue: (r) => r.purchaseDate },
                { key: 'end', label: 'Warranty ends', value: (r) => r.warrantyEnd, className: 'nowrap', render: (r) => stack(fmtDate(r.warrantyEnd), r.extended ? 'Extended' : ''), csvValue: (r) => r.warrantyEnd },
                { key: 'left', label: 'Days left', value: (r) => r.daysLeft, className: 'nowrap num', render: (r) => (r.daysLeft < 0 ? '—' : String(r.daysLeft)), csvValue: (r) => r.daysLeft },
                { key: 'state', label: 'Coverage', value: (r) => r.state, className: 'nowrap', render: (r) => badge(r.state) },
                { key: 'assetStatus', label: 'Asset status', value: (r) => r.assetStatus, className: 'nowrap', render: (r) => badge(r.assetStatus) },
                { key: 'claim', label: 'Claim', value: (r) => r.openClaim, className: 'nowrap', render: (r) => (r.openClaim ? link(maskedHref('/maintenance/repairs', r.openClaim), r.openClaim) : r.claims ? r.claims + ' past' : '—'), csvValue: (r) => r.openClaim },
                {
                    key: 'actions', label: 'Actions', sortable: false, csv: false, value: () => '', className: 'nowrap',
                    render: (r) => {
                        const items = [];
                        if (r.canClaim) { items.push({ label: 'File claim', title: 'File Warranty Claim', desc: 'Open a warranty claim for this equipment.', onClick: () => attempt(() => openRepairForm({ type: 'Warranty claim', assetId: r.tag }), (id) => 'Warranty claim ' + id + ' filed.') }); }
                        items.push({ label: 'Extend', title: 'Extend Warranty', desc: 'Record a longer warranty period for this equipment.', onClick: () => attempt(() => openExtendWarranty(r), 'Warranty extended for ' + r.tag + '.') });
                        return rowActions(items, r.tag);
                    },
                },
            ],
        });
        const claimsBody = claims.length ? plainTable(['Claim', 'Asset', 'Vendor', 'Fault', 'Filed', 'Cost', 'Status'], claims.map((c) => h('tr', {},
            cell('Claim', link(maskedHref('/maintenance/repairs', c.id), c.id)), cell('Asset', stack(c.equipment, c.tag)), cell('Vendor', c.vendor), cell('Fault', c.fault), cell('Filed', fmtDate(c.openedAt)),
            cell('Cost', c.finalCost === null || c.finalCost === undefined ? '—' : fmtPeso(c.finalCost)), cell('Status', badge(c.status)))))
            : emptyState({ title: 'No warranty claims yet', text: 'Use “File claim” on equipment that is still covered. Claims are tracked as repairs.' });

        setHeaderActions(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => attempt(() => openRepairForm({ type: 'Warranty claim' }), (id) => 'Warranty claim ' + id + ' filed.') }, icon('plus', 16), 'File warranty claim'));
        // The summary cards and tabs frame are rendered by app/Views/pages/shared/maintenance/warranty/index.php.
        fillKpis(root, {
            soon: { value: sum.soon, sub: sum.soon ? 'Claim or renew before they lapse' : 'Nothing expiring soon', tone: sum.soon ? 'warning' : '' },
            within90: { value: sum.within90, sub: 'Plan renewals ahead' },
            expired: { value: sum.expired, sub: 'Repairs are paid for by us' },
            claims: { value: sum.claims, sub: 'Warranty repairs in progress' },
        });
        fillTabs(root, {
            tabs: { coverage: coverage.el, claims: claimsBody },
            labels: { coverage: 'Coverage (' + rows.length + ')', claims: 'Claims (' + claims.length + ')' },
        });
    }
    await render();
}
