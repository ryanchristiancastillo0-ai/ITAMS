/*
 * Global search. Results depend on the signed-in role: staff search the organization's records, employees search only their own.
 * Nothing outside the role's scope is ever searched, counted or previewed. Destinations are portal URLs that exist for that role.
 */
import { getState, getActor } from './store.js';
import { can } from './access.js';
import { maskId, maskedHref } from '../core/idMask.js';

const has = (hay, q) => String(hay).toLowerCase().includes(q);
const MAX = 5;

export async function search(raw) {
    const q = String(raw || '').trim().toLowerCase();
    const a = getActor();
    const out = { query: String(raw || '').trim(), groups: [] };
    if (!a || q.length < 2) { return out; }
    const s = getState();
    const P = '/' + a.prefix;
    const prod = new Map(s.products.map((p) => [p.id, p])), emp = new Map(s.employees.map((e) => [e.id, e])), dep = new Map(s.departments.map((d) => [d.id, d.name]));
    const group = (label, items) => { if (items.length) { out.groups.push({ label, items: items.slice(0, MAX) }); } };
    const holderOf = (asg) => (asg ? (asg.holderType === 'employee' ? (emp.get(asg.holderId) || {}).name : dep.get(asg.holderId)) : '');

    if (a.roleId === 'employee') {
        const mine = s.assignments.filter((x) => x.holderType === 'employee' && x.holderId === a.id && x.status === 'active');
        group('My assets', mine.filter((x) => { const asset = s.assets.find((y) => y.id === x.assetId); return has([asset.id, asset.serial, prod.get(asset.productId).name].join(' '), q); })
            .map((x) => { const asset = s.assets.find((y) => y.id === x.assetId); return { title: prod.get(asset.productId).name, tag: asset.id, meta: 'S/N ' + asset.serial, badge: asset.status, href: '/employee/my-assets', assetTag: asset.id, productId: asset.productId }; }));
        group('My requests', s.requests.filter((r) => r.requesterId === a.id && has([r.id, prod.get(r.productId).name, r.status].join(' '), q)).map((r) => ({ title: prod.get(r.productId).name, tag: r.id, meta: 'Submitted ' + r.createdAt, badge: r.status, href: maskedHref('/employee/my-requests', r.id), productId: r.productId })));
        group('My return requests', s.returns.filter((r) => r.holderType === 'employee' && r.holderId === a.id && has([r.id, r.assetId, r.reason].join(' '), q)).map((r) => ({ title: r.reason, tag: r.id, meta: r.assetId, badge: r.status, href: '/employee/return-requests', assetTag: r.assetId })));
        group('My reported issues', s.incidents.filter((i) => i.reportedBy === a.id && has([i.id, i.assetId, i.type, i.description].join(' '), q)).map((i) => ({ title: i.type, tag: i.id, meta: i.assetId, badge: i.status, href: '/employee/report-issue', assetTag: i.assetId })));
        return out;
    }

    const act = new Map(s.assignments.filter((x) => x.status === 'active').map((x) => [x.assetId, x]));
    group('Assets', s.assets.filter((x) => has([x.id, x.serial, prod.get(x.productId).name, holderOf(act.get(x.id))].join(' '), q)).map((x) => ({ title: prod.get(x.productId).name, tag: x.id, meta: 'S/N ' + x.serial + (act.get(x.id) ? ' · ' + holderOf(act.get(x.id)) : ''), badge: x.status, href: maskedHref(P + '/inventory/assets', x.id), assetTag: x.id, productId: x.productId })));
    group('Employees', s.employees.filter((e) => has([maskId(e.id), e.name, e.email, dep.get(e.departmentId)].join(' '), q)).map((e) => ({ title: e.name, tag: maskId(e.id), meta: e.position + ' · ' + dep.get(e.departmentId), badge: e.status === 'active' ? '' : 'Inactive', href: P + '/organization/employees/' + maskId(e.id) })));
    if (can('users.manage')) { group('Users', s.users.filter((u) => has([maskId(u.id), maskId(u.employeeId), u.email, u.role, (emp.get(u.employeeId) || {}).name].join(' '), q)).map((u) => ({ title: (emp.get(u.employeeId) || {}).name, tag: maskId(u.id), meta: u.email, badge: u.status, href: P + '/system/users?q=' + encodeURIComponent(maskId(u.id)) }))); }
    group('Products', s.products.filter((p) => has([p.id, p.name, p.brand, p.modelNumber].join(' '), q)).map((p) => ({ title: p.name, tag: p.id, meta: p.tracking === 'quantity' ? 'Consumable' : 'Individually tracked', badge: '', href: P + '/catalog/models?q=' + encodeURIComponent(p.name), productId: p.id })));
    if (can('suppliers.manage')) { group('Suppliers', s.suppliers.filter((x) => has([x.id, x.name].join(' '), q)).map((x) => ({ title: x.name, tag: x.id, meta: '', badge: '', href: P + '/catalog/suppliers?q=' + encodeURIComponent(x.name) }))); }
    if (can('requests.review')) { group('Requests', s.requests.filter((r) => has([r.id, (emp.get(r.requesterId) || {}).name, prod.get(r.productId).name].join(' '), q)).map((r) => ({ title: prod.get(r.productId).name, tag: r.id, meta: (emp.get(r.requesterId) || {}).name, badge: r.status, href: maskedHref(P + '/requests', r.id), productId: r.productId }))); }
    const tx = [];
    s.assignments.filter((x) => has([x.id, x.assetId, holderOf(x)].join(' '), q)).forEach((x) => tx.push({ title: 'Assignment · ' + x.assetId, tag: x.id, meta: holderOf(x), badge: x.status === 'active' ? 'Assigned' : 'Returned', href: maskedHref(P + '/assignments', x.id), assetTag: x.assetId }));
    s.returns.filter((x) => has([x.id, x.assetId].join(' '), q)).forEach((x) => tx.push({ title: 'Return · ' + x.assetId, tag: x.id, meta: x.reason, badge: x.status, href: maskedHref(P + '/returns', x.id), assetTag: x.assetId }));
    s.transfers.filter((x) => has([x.id, x.assetId].join(' '), q)).forEach((x) => tx.push({ title: 'Transfer · ' + x.assetId, tag: x.id, meta: x.type, badge: x.status, href: maskedHref(P + '/transfers', x.id), assetTag: x.assetId }));
    s.issuances.filter((x) => has([x.id, x.purpose].join(' '), q)).forEach((x) => tx.push({ title: 'Issuance · ' + x.purpose, tag: x.id, meta: dep.get(x.departmentId), badge: x.status, href: maskedHref(P + '/issuance', x.id), productId: x.lines && x.lines[0] ? x.lines[0].productId : null }));
    group('Transactions', tx);
    if (can('departments.manage')) { group('Departments', s.departments.filter((d) => has([d.id, d.name].join(' '), q)).map((d) => ({ title: d.name, tag: d.id, meta: '', badge: d.active ? '' : 'Inactive', href: P + '/organization/departments?q=' + encodeURIComponent(d.name) }))); }
    return out;
}
