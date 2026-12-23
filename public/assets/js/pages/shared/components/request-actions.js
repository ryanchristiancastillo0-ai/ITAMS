import { markFulfilled } from '../../../services/requestService.js';
import { openAssignForm, openIssuanceForm } from './transaction-dialogs.js';

/**
 * Fulfil an approved request through the real workflow: equipment is assigned to the requester, supplies are issued to their department.
 * Returns the new assignment/issuance id, or null when the dialog was cancelled.
 */
export async function fulfilRequest(row) {
    if (row.kind === 'Equipment') {
        const id = await openAssignForm({ employeeId: row.requesterId, productId: row.productId });
        if (id == null) { return null; }
        await markFulfilled(row.id, 'assignment', id);
        return id;
    }
    const res = await openIssuanceForm({ departmentId: row.departmentId, recipientId: row.requesterId, productId: row.productId, qty: row.qty, purpose: 'Request ' + row.id });
    if (res == null) { return null; }
    if (res.status !== 'Completed') { throw new Error('The issuance was saved as pending. Issue it first, then fulfil the request.'); }
    await markFulfilled(row.id, 'issuance', res.id);
    return res.id;
}
