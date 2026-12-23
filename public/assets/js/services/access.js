/*
 * Capability checks for the demo. The server sends the signed-in role's capability list (config/permissions.php) as ctx.caps
 * and main.js stores it on the actor. Services call requireCap() before changing data, so a hidden button is never the only
 * protection. This is a demo guardrail: production must enforce the same rules on the server.
 */
import { getActor } from './store.js';

export const actorRole = () => { const a = getActor(); return a ? a.roleId || '' : ''; };
export const actorCaps = () => { const a = getActor(); return a && Array.isArray(a.caps) ? a.caps : []; };
export const can = (cap) => actorCaps().includes(cap);

/** Throws unless the current actor holds the capability. Seed and system code (no actor) is not restricted. */
export function requireCap(cap, message) {
    if (!getActor()) { return; }
    if (!can(cap)) { throw new Error(message || 'You do not have permission to do this.'); }
}

/** Employees may only act on their own records. */
export const isEmployeeActor = () => actorRole() === 'employee';
export function requireSelf(employeeId, message) {
    const a = getActor();
    if (a && a.roleId === 'employee' && a.id !== employeeId) { throw new Error(message || 'You can only do this for your own records.'); }
}
