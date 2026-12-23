/* Read-only audit trail (admin). Entries are only ever appended by services; nothing here can change or delete them. */
import { getState } from './store.js';
import { requireCap } from './access.js';

export async function listAudit() {
    requireCap('audit.view');
    const s = getState();
    return s.audit.map((a) => ({ id: a.id, at: a.at, date: String(a.at || '').slice(0, 10), actor: a.actor || 'System', actorId: a.actorId || '', role: a.role || '', action: a.action, module: a.module, record: a.record || '', reason: a.reason || '', before: a.before, after: a.after }))
        .sort((x, y) => (y.at + y.id).localeCompare(x.at + x.id));
}
export async function auditFacets() {
    const rows = await listAudit();
    const uniq = (k) => [...new Set(rows.map((r) => r[k]).filter(Boolean))].sort();
    return { actors: uniq('actor'), modules: uniq('module'), actions: uniq('action') };
}
