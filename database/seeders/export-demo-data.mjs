// Developer tool (optional): re-exports the browser demo data (public/assets/js/mock/seed.js) as JSON rows whose keys are
// the real database column names. The PHP seeders only read these files, so the database starts with exactly the demo data.
//   node database/seeders/export-demo-data.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const { generateSeed, DEPT_FLOOR } = await import(pathToFileURL(path.resolve(here, '../../public/assets/js/mock/seed.js')).href);
const s = generateSeed();
const out = path.join(here, 'data');
mkdirSync(out, { recursive: true });

const n = (v) => (v === undefined || v === '' ? null : v);
const b = (v) => (v ? 1 : 0);
const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));
const day = (v) => (v ? String(v).slice(0, 10) : null);
const dt = (v) => (v ? String(v).replace('T', ' ').replace(/\.\d+Z$/, '').replace(/Z$/, '') : null);
const files = {};
const put = (name, rows) => { files[name] = rows; };

put('departments', s.departments.map((d) => ({ id: d.id, name: d.name, floor_id: d.floorId || DEPT_FLOOR[d.name] || null, is_active: b(d.active) })));
// parents before children so the self-referencing foreign key is satisfied
const depth = (l) => (l.parentId ? 1 + depth(s.locations.find((x) => x.id === l.parentId)) : 0);
put('locations', [...s.locations].sort((x, y) => depth(x) - depth(y)).map((l) => ({ id: l.id, name: l.name, type: l.type, parent_id: n(l.parentId) })));
put('employees', s.employees.map((e) => ({ id: e.id, name: e.name, department_id: e.departmentId, position: e.position, email: e.email, phone: n(e.phone), status: e.status, hire_date: day(e.hireDate) })));
put('users', s.users.map((u) => ({ id: u.id, employee_id: u.employeeId, email: u.email, role_id: u.role, status: u.status, password_hash: null, last_login_at: day(u.lastLogin), created_at: day(u.createdAt) })));
put('categories', s.categories.map((c) => ({ id: c.id, name: c.name, tracking: c.tracking, is_active: b(c.active) })));
put('suppliers', s.suppliers.map((x) => ({ id: x.id, name: x.name, contact_person: n(x.contactPerson), email: n(x.email), phone: n(x.phone), is_active: b(x.active) })));
put('products', s.products.map((p) => ({ id: p.id, name: p.name, brand: n(p.brand), model_number: n(p.modelNumber), category_id: p.categoryId, tracking: p.tracking, unit: p.unit, unit_cost: p.unitCost, warranty_months: p.warrantyMonths || 0, min_stock: p.minStock || 0, specs: json(p.specs || {}), data_bearing: b(p.dataBearing), is_active: b(p.active) })));
put('assets', s.assets.map((a) => ({ id: a.id, product_id: a.productId, serial: a.serial, department_id: n(a.departmentId), status: a.status, condition_state: a.condition || 'Good', purchase_date: day(a.purchaseDate), unit_cost: a.unitCost, supplier_id: n(a.supplierId), warranty_end: day(a.warrantyEnd), location_id: n(a.locationId) })));
put('assignments', s.assignments.map((a) => ({ id: a.id, asset_id: a.assetId, holder_type: a.holderType, holder_id: a.holderId, contact_id: n(a.contactId), kind: a.kind, start_date: day(a.startDate), expected_return: day(a.expectedReturn), is_acknowledged: b(a.acknowledged), acknowledged_at: day(a.acknowledgedAt), dispute_note: n(a.dispute && a.dispute.note), status: a.status, end_date: day(a.endDate), end_reason: n(a.endReason) })));
put('supply_balances', s.supplyBalances.map((x) => ({ product_id: x.productId, location_id: x.locationId, qty: x.qty })));
put('stock_movements', s.stockMovements.map((m) => ({ id: m.id, product_id: m.productId, location_id: m.locationId, type: m.type, qty: m.qty, qty_before: m.before, qty_after: m.after, movement_date: day(m.date), reference: n(m.reference), note: n(m.note) })));
put('receipts', s.receipts.map((r) => ({ id: r.id, supplier_id: r.supplierId, po_ref: n(r.poRef), delivery_no: n(r.deliveryNo), delivery_date: day(r.deliveryDate), location_id: r.locationId, received_by: r.receivedBy, notes: n(r.notes), status: r.status, created_at: dt(r.createdAt) })));
put('receipt_lines', s.receipts.flatMap((r) => r.lines.map((l, i) => ({ receipt_id: r.id, line_no: i + 1, product_id: l.productId, tracking: l.tracking, ordered: l.ordered, received: l.received, accepted: l.accepted, rejected: l.rejected, reject_reason: n(l.rejectReason), unit_cost: l.unitCost, location_id: n(l.locationId) }))));
put('physical_counts', s.physicalCounts.map((c) => ({ id: c.id, location_id: c.locationId, status: c.status, started_by: c.startedBy, started_at: dt(c.startedAt), completed_at: dt(c.completedAt), approved_by: n(c.approvedBy), summary: json(c.summary), snapshot: json(c.snapshot), observed_assets: json(c.observedAssets), observed_supplies: json(c.observedSupplies), proposals: json(c.proposals) })));
put('issuances', s.issuances.map((i) => ({ id: i.id, department_id: i.departmentId, recipient_id: i.recipientId, requested_by: i.requestedBy, requested_at: day(i.requestedAt), issued_by: n(i.issuedBy), issued_at: day(i.issuedAt), purpose: i.purpose, notes: n(i.notes), status: i.status })));
put('issuance_lines', s.issuances.flatMap((i) => i.lines.map((l, k) => ({ issuance_id: i.id, line_no: k + 1, product_id: l.productId, qty: l.qty, allocations: json(l.allocations || []) }))));
put('transfers', s.transfers.map((t) => ({ id: t.id, type: t.type, asset_id: t.assetId, from_location_id: n(t.fromLocationId), to_location_id: n(t.toLocationId), reason: t.reason, requested_by: t.requestedBy, requested_at: day(t.requestedAt), expected_date: day(t.expectedDate), status: t.status, completed_at: day(t.completedAt), assignment_id: n(t.assignmentId), from_holder_type: n(t.fromHolderType), from_holder_id: n(t.fromHolderId), to_holder_type: n(t.toHolderType), to_holder_id: n(t.toHolderId), to_contact_id: n(t.toContactId) })));
put('returns', s.returns.map((r) => ({ id: r.id, assignment_id: r.assignmentId, asset_id: r.assetId, holder_type: r.holderType, holder_id: r.holderId, reason: r.reason, notes: n(r.notes), source: r.source || 'Staff', preferred_date: day(r.preferredDate), requested_at: day(r.requestedAt), requested_by: n(r.requestedBy), status: r.status, received_at: day(r.receivedAt), received_by: n(r.receivedBy), inspection_condition: n(r.inspection && r.inspection.condition), accessories_complete: r.inspection && r.inspection.accessoriesComplete !== undefined && r.inspection.accessoriesComplete !== null ? b(r.inspection.accessoriesComplete) : null, data_wiped: r.inspection && r.inspection.dataWiped !== undefined && r.inspection.dataWiped !== null ? b(r.inspection.dataWiped) : null, inspection_notes: n(r.inspection && r.inspection.notes), outcome: n(r.outcome), location_id: n(r.locationId) })));
put('incidents', s.incidents.map((i) => ({ id: i.id, asset_id: i.assetId, reported_by: i.reportedBy, reported_at: day(i.reportedAt), type: i.type, severity: i.severity, description: i.description, status: i.status, assigned_to: n(i.assignedTo), resolution: n(i.resolution), resolved_at: day(i.resolvedAt), repair_id: n(i.repairId) })));
put('repairs', s.repairs.map((r) => ({ id: r.id, asset_id: r.assetId, incident_id: n(r.incidentId), type: r.type, vendor_id: n(r.vendorId), fault: r.fault, status: r.status, opened_at: day(r.openedAt), opened_by: r.openedBy, expected_date: day(r.expectedDate), estimate: n(r.estimate), final_cost: n(r.finalCost), completed_at: day(r.completedAt), outcome: n(r.outcome), condition_after: n(r.conditionAfter), notes: n(r.notes) })));
put('retirements', s.retirements.map((r) => ({ id: r.id, asset_id: r.assetId, reason: r.reason, method: r.method, proposed_by: r.proposedBy, proposed_at: day(r.proposedAt), status: r.status, approved_by: n(r.approvedBy), approved_at: day(r.approvedAt), completed_at: day(r.completedAt), data_wiped: r.dataWiped === null || r.dataWiped === undefined ? null : b(r.dataWiped), certificate_ref: n(r.certificateRef), notes: n(r.notes), book_value: n(r.bookValue) })));
put('clearances', s.clearances.map((c) => ({ id: c.id, employee_id: c.employeeId, reason: c.reason, last_day: day(c.lastDay), status: c.status, started_at: day(c.startedAt), started_by: c.startedBy, completed_at: day(c.completedAt) })));
put('clearance_items', s.clearances.flatMap((c) => c.items.map((i, k) => ({ clearance_id: c.id, item_key: i.key, sort_order: k + 1, label: i.label, is_auto: b(i.auto), status: i.status, done_at: day(i.doneAt), done_by: n(i.doneBy), note: n(i.note) }))));
put('requests', s.requests.map((r) => ({ id: r.id, requester_id: r.requesterId, kind: r.kind, category_id: r.categoryId, product_id: r.productId, qty: r.qty, needed_by: day(r.neededBy), justification: r.justification, notes: n(r.notes), created_at: day(r.createdAt), status: r.status, decided_by: n(r.decidedBy), decided_at: day(r.decidedAt), decision_note: n(r.decisionNote), fulfilment_type: n(r.fulfilment && r.fulfilment.type), fulfilment_ref: n(r.fulfilment && r.fulfilment.ref) })));
put('notifications', s.notifications.map((x) => ({ id: x.id, to_employee_id: n(x.toId), to_role: n(x.toRole), by_employee_id: n(x.byId), type: x.type, text: x.text, path: n(x.path), employee_path: n(x.employeePath), created_at: dt(x.at) })));
put('audit_logs', s.audit.map((a) => ({ id: a.id, occurred_at: dt(a.at), actor_id: n(a.actorId), actor_name: a.actor, role_label: n(a.role), module: a.module, action: a.action, record: n(a.record), before_state: json(a.before), after_state: json(a.after), reason: n(a.reason) })));
put('settings', [{ setting_key: 'org', setting_value: json(s.settings.org) }, { setting_key: 'prefs', setting_value: json(s.settings.prefs || {}) }]);
// The embedded "events" arrays of each workflow become one shared timeline table.
const ev = [];
const feed = (list, type) => list.forEach((r) => (r.events || []).forEach((e, i) => ev.push({ record_type: type, record_id: r.id, seq: i + 1, event_date: day(e.date), status: e.status, actor: n(e.by), note: n(e.note), reference: n(e.ref) })));
feed(s.issuances, 'issuance'); feed(s.transfers, 'transfer'); feed(s.returns, 'return'); feed(s.incidents, 'incident'); feed(s.repairs, 'repair');
feed(s.retirements, 'retirement'); feed(s.clearances, 'clearance'); feed(s.requests, 'request'); feed(s.physicalCounts, 'physical_count');
put('record_events', ev);

for (const [name, rows] of Object.entries(files)) { writeFileSync(path.join(out, name + '.json'), JSON.stringify(rows, null, 1) + '\n'); }
console.log(Object.entries(files).map(([k, v]) => k + ': ' + v.length).join('\n'));
