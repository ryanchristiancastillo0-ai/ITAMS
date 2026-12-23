/*
 * Reports. Operational reports (reports.operational) are for admin and IT staff. Administrative reports (reports.administrative:
 * costs, values, audit and clearance summaries) are admin only. Rows are computed from the shared records when a report is opened.
 */
import { getState } from './store.js';
import { can, requireCap } from './access.js';
import { bookValue } from './retirementService.js';
import { stockStatus } from './supplyService.js';

const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

const maps = (s) => ({ prod: new Map(s.products.map((p) => [p.id, p])), cat: new Map(s.categories.map((c) => [c.id, c.name])), dep: new Map(s.departments.map((d) => [d.id, d.name])), loc: new Map(s.locations.map((l) => [l.id, l.name])), emp: new Map(s.employees.map((e) => [e.id, e])) });
const holder = (s, m, a) => (a ? (a.holderType === 'employee' ? (m.emp.get(a.holderId) || {}).name : m.dep.get(a.holderId)) : '');

const REPORTS = [
    { id: 'asset-register', title: 'Asset register', cap: 'reports.operational', description: 'Every tracked asset with its status, holder and location.',
        columns: [['tag', 'Asset tag'], ['equipment', 'Equipment'], ['category', 'Category'], ['status', 'Status'], ['holder', 'Holder'], ['department', 'Owning department'], ['location', 'Location'], ['condition', 'Condition']],
        rows(s, m) { const act = new Map(s.assignments.filter((a) => a.status === 'active').map((a) => [a.assetId, a])); return s.assets.map((a) => { const p = m.prod.get(a.productId); return { tag: a.id, equipment: p.name, category: m.cat.get(p.categoryId), status: a.status, holder: holder(s, m, act.get(a.id)), department: m.dep.get(a.departmentId), location: a.locationId ? m.loc.get(a.locationId) : 'Unknown', condition: a.condition }; }); } },
    { id: 'accountability', title: 'Equipment accountability', cap: 'reports.operational', description: 'Who holds what, since when, and whether receipt was acknowledged.',
        columns: [['assignment', 'Assignment'], ['tag', 'Asset tag'], ['equipment', 'Equipment'], ['holder', 'Holder'], ['department', 'Department'], ['kind', 'Type'], ['since', 'Since'], ['due', 'Return by'], ['acknowledged', 'Acknowledged']],
        rows(s, m) { return s.assignments.filter((a) => a.status === 'active').map((a) => { const asset = s.assets.find((x) => x.id === a.assetId), e = a.holderType === 'employee' ? m.emp.get(a.holderId) : null; return { assignment: a.id, tag: a.assetId, equipment: m.prod.get(asset.productId).name, holder: holder(s, m, a), department: e ? m.dep.get(e.departmentId) : m.dep.get(a.holderId), kind: a.kind === 'loan' ? 'Loan' : 'Permanent', since: a.startDate, due: a.expectedReturn || '', acknowledged: a.acknowledged ? 'Yes' : 'No' }; }); } },
    { id: 'supply-stock', title: 'Supply stock levels', cap: 'reports.operational', description: 'Quantity on hand against the minimum for every consumable.',
        columns: [['name', 'Supply'], ['category', 'Category'], ['qty', 'On hand', 'num'], ['min', 'Minimum', 'num'], ['status', 'Status']],
        rows(s, m) { return s.products.filter((p) => p.tracking === 'quantity' && p.active).map((p) => { const qty = s.supplyBalances.filter((b) => b.productId === p.id).reduce((n, b) => n + b.qty, 0); return { name: p.name, category: m.cat.get(p.categoryId), qty, min: p.minStock || 0, status: stockStatus(qty, p.minStock || 0) }; }); } },
    { id: 'warranty', title: 'Warranty coverage', cap: 'reports.operational', description: 'Warranty end date and days remaining for equipment still in service.',
        columns: [['tag', 'Asset tag'], ['equipment', 'Equipment'], ['status', 'Asset status'], ['end', 'Warranty ends'], ['left', 'Days left', 'num'], ['state', 'Coverage']],
        rows(s, m) { const w = (s.settings.org || {}).warrantyAlertDays || 30; return s.assets.filter((a) => a.status !== 'Retired').map((a) => { const left = days(s.today, a.warrantyEnd); return { tag: a.id, equipment: m.prod.get(a.productId).name, status: a.status, end: a.warrantyEnd, left, state: left < 0 ? 'Expired' : left <= w ? 'Expiring soon' : 'Active' }; }).sort((x, y) => x.left - y.left); } },
    { id: 'open-maintenance', title: 'Open maintenance', cap: 'reports.operational', description: 'Incidents and repairs that are not finished.',
        columns: [['ref', 'Reference'], ['kind', 'Kind'], ['tag', 'Asset tag'], ['detail', 'Detail'], ['opened', 'Opened'], ['status', 'Status']],
        rows(s) { return [...s.incidents.filter((i) => ['Open', 'In Progress'].includes(i.status)).map((i) => ({ ref: i.id, kind: 'Incident · ' + i.type, tag: i.assetId, detail: i.description, opened: i.reportedAt, status: i.status })), ...s.repairs.filter((r) => ['Requested', 'In Progress', 'Awaiting Parts'].includes(r.status)).map((r) => ({ ref: r.id, kind: 'Repair · ' + r.type, tag: r.assetId, detail: r.fault, opened: r.openedAt, status: r.status }))]; } },
    { id: 'requests', title: 'Equipment requests', cap: 'reports.operational', description: 'All requests with their decision and how long they took.',
        columns: [['id', 'Request'], ['requester', 'Requester'], ['item', 'Item'], ['qty', 'Qty', 'num'], ['created', 'Submitted'], ['status', 'Status'], ['days', 'Days to decide', 'num']],
        rows(s, m) { return s.requests.map((r) => ({ id: r.id, requester: (m.emp.get(r.requesterId) || {}).name, item: m.prod.get(r.productId).name, qty: r.qty, created: r.createdAt, status: r.status, days: r.decidedAt ? days(r.createdAt, r.decidedAt) : '' })); } },

    { id: 'by-department', title: 'Equipment by department', cap: 'reports.administrative', description: 'Equipment owned by each department with the purchase value.',
        columns: [['department', 'Department'], ['assets', 'Assets', 'num'], ['assigned', 'Assigned', 'num'], ['available', 'Available', 'num'], ['other', 'On hold / repair', 'num'], ['value', 'Purchase value', 'money']],
        rows(s, m) { return s.departments.map((d) => { const a = s.assets.filter((x) => x.departmentId === d.id && !['Retired', 'Lost'].includes(x.status)); return { department: d.name, assets: a.length, assigned: a.filter((x) => x.status === 'Assigned').length, available: a.filter((x) => x.status === 'Available').length, other: a.filter((x) => ['On Hold', 'Under Repair'].includes(x.status)).length, value: a.reduce((n, x) => n + (x.unitCost || 0), 0) }; }); } },
    { id: 'valuation', title: 'Acquisition and book value', cap: 'reports.administrative', description: 'Purchase cost and straight-line book value of equipment in service.',
        columns: [['tag', 'Asset tag'], ['equipment', 'Equipment'], ['purchased', 'Purchased'], ['cost', 'Purchase cost', 'money'], ['book', 'Book value', 'money']],
        rows(s, m) { return s.assets.filter((a) => !['Retired', 'Lost'].includes(a.status)).map((a) => ({ tag: a.id, equipment: m.prod.get(a.productId).name, purchased: a.purchaseDate, cost: a.unitCost || 0, book: bookValue(a, s.today) })); } },
    { id: 'repair-costs', title: 'Repair costs', cap: 'reports.administrative', description: 'Every repair with its estimate and final cost.',
        columns: [['id', 'Repair'], ['tag', 'Asset tag'], ['type', 'Type'], ['opened', 'Opened'], ['status', 'Status'], ['estimate', 'Estimate', 'money'], ['final', 'Final cost', 'money']],
        rows(s) { return s.repairs.map((r) => ({ id: r.id, tag: r.assetId, type: r.type, opened: r.openedAt, status: r.status, estimate: r.estimate || 0, final: r.finalCost == null ? '' : r.finalCost })); } },
    { id: 'retirements', title: 'Retirement and disposal', cap: 'reports.administrative', description: 'Retirement proposals, decisions and disposal records.',
        columns: [['id', 'Reference'], ['tag', 'Asset tag'], ['reason', 'Reason'], ['method', 'Method'], ['status', 'Status'], ['book', 'Book value', 'money'], ['data', 'Data removal']],
        rows(s) { return s.retirements.map((r) => ({ id: r.id, tag: r.assetId, reason: r.reason, method: r.method, status: r.status, book: r.bookValue || 0, data: r.dataWiped === null ? 'n/a' : r.dataWiped ? 'Confirmed' : 'Required' })); } },
    { id: 'clearances', title: 'IT clearance status', cap: 'reports.administrative', description: 'Offboarding clearances and what is still outstanding.',
        columns: [['id', 'Clearance'], ['employee', 'Employee'], ['reason', 'Reason'], ['last', 'Last day'], ['status', 'Status'], ['equipment', 'Equipment out', 'num']],
        rows(s, m) { return s.clearances.map((c) => ({ id: c.id, employee: (m.emp.get(c.employeeId) || {}).name, reason: c.reason, last: c.lastDay, status: c.status, equipment: s.assignments.filter((a) => a.status === 'active' && a.holderType === 'employee' && a.holderId === c.employeeId).length })); } },
    { id: 'audit-summary', title: 'Activity by module', cap: 'reports.administrative', description: 'How many recorded changes each module has.',
        columns: [['module', 'Module'], ['entries', 'Entries', 'num'], ['last', 'Latest entry']],
        rows(s) { const g = new Map(); s.audit.forEach((a) => { const r = g.get(a.module) || { module: a.module, entries: 0, last: '' }; r.entries++; if (a.at.slice(0, 10) > r.last) { r.last = a.at.slice(0, 10); } g.set(a.module, r); }); return [...g.values()].sort((x, y) => y.entries - x.entries); } },
];

/** The reports the signed-in role may open. */
export async function listReports() { return REPORTS.filter((r) => can(r.cap)).map(({ id, title, description, cap }) => ({ id, title, description, administrative: cap === 'reports.administrative' })); }

export async function runReport(id) {
    const def = REPORTS.find((r) => r.id === id);
    if (!def) { return null; }
    requireCap(def.cap);
    const s = getState();
    return { id: def.id, title: def.title, description: def.description, columns: def.columns.map(([key, label, kind]) => ({ key, label, kind: kind || 'text' })), rows: def.rows(s, maps(s)), generatedAt: s.today };
}
