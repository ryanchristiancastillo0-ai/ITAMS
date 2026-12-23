/* Dashboard figures for the admin and IT staff portals. Everything is derived from the shared records on every call (no stored totals). */
import { getState } from './store.js';
import { requireCap } from './access.js';
import { OPEN_REPAIR } from './txCommon.js';
import { stockStatus } from './supplyService.js';
import { maskedHref } from '../core/idMask.js';

const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
const live = (s) => s.assets.filter((a) => !a.archivedAt && !['Retired', 'Lost'].includes(a.status));
const activeAsg = (s) => s.assignments.filter((a) => a.status === 'active');
const openLoss = (s) => s.incidents.filter((i) => ['Open', 'In Progress'].includes(i.status) && ['Loss', 'Theft', 'Damage'].includes(i.type));

function supplyStatus(s) {
    return s.products.filter((p) => p.tracking === 'quantity' && p.active).map((p) => {
        const qty = s.supplyBalances.filter((b) => b.productId === p.id).reduce((n, b) => n + b.qty, 0);
        return { id: p.id, name: p.name, unit: p.unit, qty, min: p.minStock || 0, status: stockStatus(qty, p.minStock || 0) };
    });
}
const breakdown = (s, key, names) => {
    const out = new Map();
    live(s).forEach((a) => {
        const k = names(a); if (!k) { return; }
        const r = out.get(k) || { name: k, total: 0, assigned: 0, available: 0, other: 0 };
        r.total++; if (a.status === 'Assigned') { r.assigned++; } else if (a.status === 'Available') { r.available++; } else { r.other++; }
        out.set(k, r);
    });
    return [...out.values()].sort((x, y) => y.total - x.total);
};
const recent = (s, modules, n = 8) => s.audit.slice().sort((x, y) => (y.at + y.id).localeCompare(x.at + x.id)).filter((a) => !modules || modules.includes(a.module)).slice(0, n)
    .map((a) => ({ at: a.at, action: a.action, record: a.record, actor: a.actor, module: a.module }));
const clearanceReady = (s) => s.clearances.filter((c) => c.status === 'In Progress' && !activeAsg(s).some((a) => a.holderType === 'employee' && a.holderId === c.employeeId)
    && !activeAsg(s).some((a) => a.holderType === 'department' && a.contactId === c.employeeId) && c.items.filter((i) => !i.auto).every((i) => i.status === 'Done')).length;

export async function adminDashboard() {
    requireCap('dashboard.admin.view');
    const s = getState(), a = live(s), act = activeAsg(s);
    const byStatus = (st) => a.filter((x) => x.status === st).length;
    const empName = new Map(s.employees.map((e) => [e.id, e]));
    const deps = new Map(s.departments.map((d) => [d.id, d.name])), cats = new Map(s.categories.map((c) => [c.id, c.name])), prods = new Map(s.products.map((p) => [p.id, p]));
    const repairs = s.repairs;
    const spent = repairs.filter((r) => r.completedAt && r.finalCost != null && days(r.completedAt, s.today) <= 365).reduce((n, r) => n + r.finalCost, 0);
    const sup = supplyStatus(s);
    return {
        today: s.today,
        kpis: { active: a.length, available: byStatus('Available'), assigned: byStatus('Assigned'), repair: byStatus('Under Repair'), onHold: byStatus('On Hold'), departments: s.departments.filter((d) => d.active).length, holders: new Set(act.filter((x) => x.holderType === 'employee').map((x) => x.holderId)).size },
        byDepartment: breakdown(s, 'dept', (x) => deps.get(x.departmentId)), byCategory: breakdown(s, 'cat', (x) => cats.get(prods.get(x.productId).categoryId)),
        statusSummary: ['Available', 'Assigned', 'Under Repair', 'On Hold', 'Lost', 'Retired'].map((st) => ({ status: st, count: s.assets.filter((x) => x.status === st).length })),
        finance: { acquisition: a.reduce((n, x) => n + (x.unitCost || 0), 0), repairSpent12m: spent, repairOpenEstimate: repairs.filter((r) => OPEN_REPAIR.includes(r.status)).reduce((n, r) => n + (r.estimate || 0), 0), openRepairs: repairs.filter((r) => OPEN_REPAIR.includes(r.status)).length },
        supplies: { counts: ['In Stock', 'Low Stock', 'Out of Stock'].map((st) => ({ status: st, count: sup.filter((x) => x.status === st).length })), worst: sup.filter((x) => x.status !== 'In Stock').sort((p, q) => p.qty - q.qty).slice(0, 5) },
        decisions: [
            { label: 'Pending equipment requests', count: s.requests.filter((r) => r.status === 'Pending').length, tone: 'warning', href: '/requests' },
            { label: 'Retirement proposals', count: s.retirements.filter((r) => r.status === 'Proposed').length, tone: 'warning', href: '/maintenance/retirement' },
            { label: 'Inventory adjustments awaiting approval', count: s.physicalCounts.reduce((n, c) => n + (c.proposals || []).filter((p) => p.status === 'Pending').length, 0), tone: 'warning', href: '/inventory/count' },
            { label: 'Clearances ready for approval', count: clearanceReady(s), tone: 'info', href: '/organization/clearance' },
            { label: 'Unresolved loss or damage cases', count: openLoss(s).length, tone: 'danger', href: '/maintenance/incidents' },
        ],
        accountability: [
            { label: 'Overdue equipment', count: act.filter((x) => x.kind === 'loan' && x.expectedReturn && x.expectedReturn < s.today).length, tone: 'danger', href: '/assignments' },
            { label: 'Inactive employees still holding equipment', count: act.filter((x) => x.holderType === 'employee' && (empName.get(x.holderId) || {}).status === 'inactive').length, tone: 'danger', href: '/organization/employees' },
            { label: 'Clearances with equipment outstanding', count: s.clearances.filter((c) => ['Pending', 'In Progress'].includes(c.status) && act.some((x) => x.holderType === 'employee' && x.holderId === c.employeeId)).length, tone: 'warning', href: '/organization/clearance' },
            { label: 'Pending acknowledgements', count: act.filter((x) => !x.acknowledged).length, tone: 'warning', href: '/assignments' },
        ],
        activity: recent(s, null, 8),
    };
}

export async function staffDashboard() {
    requireCap('dashboard.staff.view');
    const s = getState(), act = activeAsg(s);
    const lbl = (id) => { const a = s.assets.find((x) => x.id === id); return a ? a.id + ' · ' + s.products.find((p) => p.id === a.productId).name : id; };
    const emp = (id) => (s.employees.find((e) => e.id === id) || {}).name || id;
    const pendingReturns = s.returns.filter((r) => r.status === 'Pending'), onHold = s.assets.filter((a) => a.status === 'On Hold'), repairsOpen = s.repairs.filter((r) => OPEN_REPAIR.includes(r.status));
    const pendingReq = s.requests.filter((r) => r.status === 'Pending'), ready = s.requests.filter((r) => ['Approved', 'Waiting for Stock'].includes(r.status));
    const queue = [];
    pendingReq.forEach((r) => queue.push({ tone: 'warning', kind: 'Request', text: r.id + ' · ' + emp(r.requesterId) + ' needs ' + ((s.products.find((p) => p.id === r.productId) || {}).name || 'equipment'), href: maskedHref('/requests', r.id) }));
    ready.filter((r) => r.status === 'Approved').forEach((r) => queue.push({ tone: 'info', kind: 'Prepare', text: 'Prepare ' + r.id + ' for ' + emp(r.requesterId), href: maskedHref('/requests', r.id) }));
    pendingReturns.forEach((r) => queue.push({ tone: 'warning', kind: 'Return', text: (r.source === 'Employee' ? emp(r.holderId) + ' requested to return ' : 'Receive ') + lbl(r.assetId), href: maskedHref('/returns', r.id) }));
    s.incidents.filter((i) => i.status === 'Open').forEach((i) => queue.push({ tone: 'danger', kind: 'Issue', text: i.id + ' · ' + i.type.toLowerCase() + ' on ' + lbl(i.assetId), href: maskedHref('/maintenance/incidents', i.id) }));
    onHold.slice(0, 5).forEach((a) => queue.push({ tone: 'warning', kind: 'Inspect', text: 'Inspect ' + lbl(a.id) + ' (on hold)', href: maskedHref('/inventory/assets', a.id) }));
    repairsOpen.filter((r) => r.expectedDate && r.expectedDate < s.today).forEach((r) => queue.push({ tone: 'danger', kind: 'Repair', text: r.id + ' is past its expected date (' + r.expectedDate + ')', href: maskedHref('/maintenance/repairs', r.id) }));
    act.filter((x) => x.kind === 'loan' && x.expectedReturn && x.expectedReturn < s.today).forEach((x) => queue.push({ tone: 'danger', kind: 'Overdue', text: 'Follow up: ' + lbl(x.assetId) + ' is overdue from ' + (x.holderType === 'employee' ? emp(x.holderId) : 'a department'), href: maskedHref('/assignments', x.id) }));
    const order = { danger: 0, warning: 1, info: 2 };
    queue.sort((p, q) => order[p.tone] - order[q.tone]);
    const window = ((s.settings || {}).org || {}).warrantyAlertDays || 30;
    const sup = supplyStatus(s).filter((x) => x.status !== 'In Stock');
    const soon = s.assets.filter((a) => !['Retired', 'Lost'].includes(a.status) && days(s.today, a.warrantyEnd) >= 0 && days(s.today, a.warrantyEnd) <= window);
    return {
        today: s.today,
        kpis: { pendingRequests: pendingReq.length, awaitingInspection: onHold.length, activeRepairs: repairsOpen.length, pendingReturns: pendingReturns.length },
        queue: queue.slice(0, 10), queueTotal: queue.length,
        alerts: {
            supplyTotal: sup.length, warrantyTotal: soon.length,
            supplies: sup.sort((p, q) => p.qty - q.qty).slice(0, 5),
            warranties: s.assets.filter((a) => !['Retired', 'Lost'].includes(a.status) && days(s.today, a.warrantyEnd) >= 0 && days(s.today, a.warrantyEnd) <= window).sort((p, q) => p.warrantyEnd.localeCompare(q.warrantyEnd)).slice(0, 5).map((a) => ({ tag: a.id, name: s.products.find((p) => p.id === a.productId).name, end: a.warrantyEnd, left: days(s.today, a.warrantyEnd) })),
            onHold: onHold.slice(0, 5).map((a) => ({ tag: a.id, name: s.products.find((p) => p.id === a.productId).name })), onHoldTotal: onHold.length, window,
        },
        recent: recent(s, ['Receiving', 'Assignments', 'Returns', 'Repairs', 'Supply Issuance', 'Requests', 'Incidents'], 8),
    };
}
