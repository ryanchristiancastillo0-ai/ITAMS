/*
 * Seed data for the role portals: system user accounts, employee equipment requests, notifications and settings.
 * Deterministic and built from the records already seeded (no random draws), so existing demo data is unchanged.
 */
const pad = (n, w = 6) => String(n).padStart(w, '0');

export function buildPortalData(s, addDays) {
    const { today, employees, assignments, assets, products, returns, incidents, retirements, supplyBalances } = s;
    const act = employees.filter((e) => e.status === 'active');
    const prod = new Map(products.map((p) => [p.id, p]));
    const asset = new Map(assets.map((a) => [a.id, a]));
    const ev = (date, status, by, note = '') => ({ date, status, by, note });

    // ---- System accounts. A person's role is independent of their department (IT employees are not automatically IT Staff).
    const itStaffIds = new Set(['EMP-000002', 'EMP-000007']);
    const users = employees.map((e, i) => ({
        id: 'USR-' + pad(i + 1, 3), employeeId: e.id, email: e.email,
        role: e.id === 'EMP-000001' ? 'admin' : itStaffIds.has(e.id) ? 'it_staff' : 'employee',
        status: e.status === 'active' ? 'Active' : 'Inactive', createdAt: e.hireDate, lastLogin: e.status === 'active' ? addDays(today, -(i % 9)) : '',
    }));

    // ---- Equipment and supply requests.
    const requests = [];
    const reqNo = () => 'REQ-' + pad(requests.length + 1);
    const laptop = products.find((p) => p.tracking === 'individual' && p.categoryId === 'CAT-01');
    const monitor = products.find((p) => p.tracking === 'individual' && p.categoryId === 'CAT-03');
    const ink = products.find((p) => p.tracking === 'quantity');
    const supplies = products.filter((p) => p.tracking === 'quantity');
    const add = (r) => { const rec = { id: reqNo(), notes: '', decidedBy: null, decidedAt: null, decisionNote: '', fulfilment: null, ...r }; requests.push(rec); return rec; };
    const own = (id) => assignments.find((a) => a.holderType === 'employee' && a.holderId === id && a.status === 'active');

    const camAsg = own('EMP-000003');
    add({ requesterId: 'EMP-000003', kind: 'Equipment', categoryId: laptop.categoryId, productId: laptop.id, qty: 1, neededBy: addDays(today, 14), justification: 'My current laptop is slow and runs out of storage when I open payroll files.',
        createdAt: addDays(today, -2), status: 'Pending', events: [ev(addDays(today, -2), 'Submitted', 'Camille Reyes')] });
    const camProd = camAsg ? prod.get(asset.get(camAsg.assetId).productId) : monitor;
    add({ requesterId: 'EMP-000003', kind: 'Equipment', categoryId: camProd.categoryId, productId: camProd.id, qty: 1, neededBy: camAsg ? camAsg.startDate : addDays(today, -200), justification: 'Needed for onboarding documents.',
        createdAt: addDays(camAsg ? camAsg.startDate : today, -6), status: 'Fulfilled', decidedBy: 'EMP-000002', decidedAt: addDays(camAsg ? camAsg.startDate : today, -4), decisionNote: 'Approved.',
        fulfilment: camAsg ? { type: 'assignment', ref: camAsg.id } : null,
        events: [ev(addDays(camAsg ? camAsg.startDate : today, -6), 'Submitted', 'Camille Reyes'), ev(addDays(camAsg ? camAsg.startDate : today, -4), 'Approved', 'Joshua Garcia'), ev(camAsg ? camAsg.startDate : today, 'Fulfilled', 'Joshua Garcia', camAsg ? 'Assigned ' + camAsg.id : '')] });
    add({ requesterId: 'EMP-000003', kind: 'Supply', categoryId: ink.categoryId, productId: ink.id, qty: 40, neededBy: addDays(today, -20), justification: 'Stock for the whole year.',
        createdAt: addDays(today, -26), status: 'Rejected', decidedBy: 'EMP-000002', decidedAt: addDays(today, -24), decisionNote: 'The quantity is more than a department normally holds. Please request what you need for this month.',
        events: [ev(addDays(today, -26), 'Submitted', 'Camille Reyes'), ev(addDays(today, -24), 'Rejected', 'Joshua Garcia', 'The quantity is more than a department normally holds.')] });

    const others = act.filter((e) => !['EMP-000001', 'EMP-000002', 'EMP-000003'].includes(e.id));
    const withAsg = others.filter((e) => own(e.id));
    withAsg.slice(0, 3).forEach((e, i) => {
        const a = own(e.id), p = prod.get(asset.get(a.assetId).productId);
        add({ requesterId: e.id, kind: 'Equipment', categoryId: p.categoryId, productId: p.id, qty: 1, neededBy: a.startDate, justification: 'Replacement for the unit that failed last month.', createdAt: addDays(a.startDate, -7), status: 'Fulfilled',
            decidedBy: 'EMP-000002', decidedAt: addDays(a.startDate, -5), decisionNote: 'Approved.', fulfilment: { type: 'assignment', ref: a.id },
            events: [ev(addDays(a.startDate, -7), 'Submitted', e.name), ev(addDays(a.startDate, -5), 'Approved', 'Joshua Garcia'), ev(a.startDate, 'Fulfilled', 'Joshua Garcia', 'Assigned ' + a.id)] });
    });
    const who = (i) => others[(i * 3 + 5) % others.length];
    [[0, monitor, 'Equipment', 'Second monitor for the finance reconciliation work.'], [1, laptop, 'Equipment', 'New hire starting next week needs a laptop.'], [2, supplies[2], 'Supply', 'Toner for the department printer.']].forEach(([i, p, kind, why]) => {
        const e = who(i);
        add({ requesterId: e.id, kind, categoryId: p.categoryId, productId: p.id, qty: kind === 'Supply' ? 3 : 1, neededBy: addDays(today, 7 + i * 3), justification: why, createdAt: addDays(today, -(1 + i)), status: 'Pending', events: [ev(addDays(today, -(1 + i)), 'Submitted', e.name)] });
    });
    [[3, monitor, 'Equipment', 'Approved', 'Docking station and monitor for the hybrid setup.'], [4, supplies[0], 'Supply', 'Approved', 'Monthly printing supplies.']].forEach(([i, p, kind, status, why]) => {
        const e = who(i);
        add({ requesterId: e.id, kind, categoryId: p.categoryId, productId: p.id, qty: kind === 'Supply' ? 2 : 1, neededBy: addDays(today, 10), justification: why, createdAt: addDays(today, -6), status, decidedBy: 'EMP-000002', decidedAt: addDays(today, -4), decisionNote: 'Approved. Waiting for the next pickup slot.',
            events: [ev(addDays(today, -6), 'Submitted', e.name), ev(addDays(today, -4), 'Approved', 'Joshua Garcia')] });
    });
    const wfs = who(5);
    add({ requesterId: wfs.id, kind: 'Equipment', categoryId: laptop.categoryId, productId: laptop.id, qty: 2, neededBy: addDays(today, 21), justification: 'Two laptops for the new project team.', createdAt: addDays(today, -9), status: 'Waiting for Stock',
        decidedBy: 'EMP-000002', decidedAt: addDays(today, -8), decisionNote: 'Approved. No unit is available; waiting for the next delivery.', events: [ev(addDays(today, -9), 'Submitted', wfs.name), ev(addDays(today, -8), 'Waiting for Stock', 'Joshua Garcia', 'No unit available')] });
    const canc = who(6);
    add({ requesterId: canc.id, kind: 'Supply', categoryId: supplies[1].categoryId, productId: supplies[1].id, qty: 5, neededBy: addDays(today, -3), justification: 'Needed for a workshop that was postponed.', createdAt: addDays(today, -15), status: 'Cancelled',
        events: [ev(addDays(today, -15), 'Submitted', canc.name), ev(addDays(today, -13), 'Cancelled', canc.name, 'Workshop postponed')] });
    const rej = who(7);
    add({ requesterId: rej.id, kind: 'Equipment', categoryId: laptop.categoryId, productId: laptop.id, qty: 1, neededBy: addDays(today, -10), justification: 'Prefer a newer model.', createdAt: addDays(today, -18), status: 'Rejected', decidedBy: 'EMP-000002', decidedAt: addDays(today, -16),
        decisionNote: 'Your current laptop is under 2 years old and in good condition.', events: [ev(addDays(today, -18), 'Submitted', rej.name), ev(addDays(today, -16), 'Rejected', 'Joshua Garcia', 'Current laptop is still in good condition')] });

    // One return already requested by its holder (shows the employee-initiated flow in the staff queue).
    const empRet = returns.find((r) => r.status === 'Pending' && r.holderType === 'employee');
    if (empRet) { empRet.source = 'Employee'; empRet.requestedBy = empRet.holderId; empRet.events[0].by = (employees.find((e) => e.id === empRet.holderId) || {}).name || empRet.events[0].by; }

    // ---- Notifications (a person, or everyone with a role).
    const notifications = [];
    const note = (n) => notifications.push({ id: 'NTF-' + pad(notifications.length + 1), toId: null, toRole: null, employeePath: '', byId: null, category: 'information', priority: 'normal', ...n });
    requests.filter((r) => r.status === 'Pending').forEach((r) => note({ toRole: 'it_staff', type: 'request', category: 'pending', priority: 'normal', eventKey: 'request.submitted:' + r.id, referenceType: 'request', referenceId: r.id, text: r.id + ' from ' + employees.find((e) => e.id === r.requesterId).name + ' is waiting for approval', path: '/requests/' + r.id, at: r.createdAt + 'T08:30:00Z', byId: r.requesterId }));
    returns.filter((r) => r.status === 'Pending').slice(0, 4).forEach((r) => note({ toRole: 'it_staff', type: 'return', category: 'pending', priority: 'normal', eventKey: 'return.requested:' + r.id, referenceType: 'return', referenceId: r.id, text: r.id + ' is waiting to be received and inspected', path: '/returns/' + r.id, at: r.requestedAt + 'T09:00:00Z' }));
    incidents.filter((i) => i.status === 'Open').slice(0, 3).forEach((i) => { const critical = i.severity === 'Critical'; note({ toRole: 'it_staff', type: 'incident', category: critical ? 'critical' : 'warning', priority: critical || i.severity === 'High' ? 'high' : 'normal', eventKey: 'incident.reported:' + i.id, referenceType: 'incident', referenceId: i.id, text: i.id + ' was reported and needs attention', path: '/maintenance/incidents/' + i.id, at: i.reportedAt + 'T10:15:00Z' }); });
    retirements.filter((r) => r.status === 'Proposed').forEach((r) => note({ toRole: 'admin', type: 'retirement', category: 'pending', priority: 'normal', eventKey: 'retirement.proposed:' + r.id, referenceType: 'retirement', referenceId: r.id, text: r.id + ' retirement proposal needs your decision', path: '/maintenance/retirement/' + r.id, at: r.proposedAt + 'T11:00:00Z' }));
    const out = supplyBalances.reduce((m, b) => { m.set(b.productId, (m.get(b.productId) || 0) + b.qty); return m; }, new Map());
    products.filter((p) => p.tracking === 'quantity' && (out.get(p.id) || 0) <= (p.minStock || 0)).slice(0, 3).forEach((p) => { const empty = (out.get(p.id) || 0) === 0; note({ toRole: 'it_staff', type: 'stock', category: empty ? 'critical' : 'warning', priority: 'high', eventKey: 'stock.' + (empty ? 'out' : 'low') + ':' + p.id, referenceType: 'product', referenceId: p.id, text: p.name + (empty ? ' is out of stock' : ' is below its minimum stock'), path: '/inventory/supplies', at: addDays(today, -1) + 'T07:45:00Z' }); });
    note({ toId: 'EMP-000003', type: 'request', category: 'rejection', priority: 'normal', eventKey: 'request.rejected:REQ-000003', referenceType: 'request', referenceId: 'REQ-000003', text: 'REQ-000003 was rejected. Open it to see why.', employeePath: '/my-requests/REQ-000003', at: addDays(today, -24) + 'T14:00:00Z' });
    note({ toId: 'EMP-000003', type: 'assignment', category: 'success', priority: 'normal', eventKey: 'assignment.created:seed', text: 'Your assigned equipment was recorded. Please check My Assets.', employeePath: '/my-assets', at: addDays(today, -3) + 'T09:00:00Z' });

    // Historical audit trail derived from each record's own event log, so Audit Logs is populated from day one.
    const nameOf = new Map(employees.map((e) => [e.id, e.name]));
    const roleOf = (id) => ((users.find((u) => u.employeeId === id) || {}).role === 'admin' ? 'Administrator' : (users.find((u) => u.employeeId === id) || {}).role === 'it_staff' ? 'IT Staff' : 'Employee');
    const trail = [];
    const feed = (list, module, label) => list.forEach((r) => (r.events || []).forEach((e) => trail.push({ date: e.date, by: e.by, module, record: r.id, action: label + ' ' + String(e.status || '').toLowerCase(), note: e.note || '' })));
    feed(returns, 'Returns', 'Return'); feed(s.transfers || [], 'Transfers', 'Transfer'); feed(incidents, 'Incidents', 'Incident'); feed(s.repairs || [], 'Repairs', 'Repair');
    feed(retirements, 'Retirement', 'Retirement'); feed(s.clearances || [], 'IT Clearance', 'Clearance'); feed(requests, 'Requests', 'Request'); feed(s.issuances || [], 'Issuance', 'Issuance');
    trail.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const auditTrail = trail.map((t, i) => {
        const byName = employees.find((e) => e.name === t.by);
        const who = byName ? byName.id : (t.by && nameOf.has(t.by) ? t.by : '');
        return { id: 'AUD-' + String(i + 1).padStart(6, '0'), at: t.date + 'T09:00:00.000Z', actorId: who || null, actor: who ? nameOf.get(who) : (t.by ? String(t.by) : 'System'), role: who ? roleOf(who) : '', action: t.action.charAt(0).toUpperCase() + t.action.slice(1), module: t.module, record: t.record, before: null, after: null, reason: t.note };
    });

    return { audit: auditTrail, users, requests, notifications, notificationReads: {}, settings: { org: { name: 'ITAMS Demo Organization', warrantyAlertDays: 30, defaultLoanDays: 30 }, prefs: {} } };
}
