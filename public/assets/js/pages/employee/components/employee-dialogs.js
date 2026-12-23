/* Forms and dialogs for the employee self-service pages. Each resolves with the service result, or null when cancelled. */
import { h } from '../../../core/dom.js';
import { formModal } from '../../../core/form.js';
import { openModal } from '../../../core/modal.js';
import { badge, details, fmtDate } from '../../../core/ui.js';
import { createReturn, REASONS } from '../../../services/returnService.js';
import { createIncident } from '../../../services/incidentService.js';
import { disputeAssignment } from '../../../services/assignmentService.js';
import { returnableAssets, reportableAssets, ISSUE_CATEGORIES, URGENCIES, issueType, issueSeverity } from '../../../services/selfService.js';
import { TODAY } from '../../../mock/seed.js';
import { productImageFor } from '../../../core/productImage.js';

const sel = (placeholder, list, value, label) => [{ value: '', label: placeholder }, ...list.map((x) => ({ value: value(x), label: label(x) }))];
const EMPLOYEE_REASONS = REASONS.filter((r) => !['Employee left the company'].includes(r));

export async function openReturnRequest({ assignmentId = '' } = {}) {
    const list = (await returnableAssets()).filter((a) => !a.blocked);
    return formModal({
        title: 'Request a return', submitLabel: 'Submit request', size: 'md',
        intro: 'IT will contact you to collect the equipment. You keep it, and stay responsible for it, until IT confirms they received it.',
        fields: [
            { name: 'assignmentId', label: 'Equipment', type: 'select', required: true, value: assignmentId, options: sel('Select equipment', list, (a) => a.id, (a) => a.name + ' · ' + a.tag) },
            { name: 'reason', label: 'Reason', type: 'select', required: true, options: sel('Select a reason', EMPLOYEE_REASONS, (r) => r, (r) => r) },
            { name: 'preferredDate', label: 'Preferred return date', type: 'date', min: TODAY },
            { name: 'notes', label: 'Notes', type: 'textarea', maxlength: 200, rows: 2, help: 'Required if the reason is “Other”.' },
        ],
        onSubmit: (v) => createReturn(v),
    }).result;
}

export async function openIssueReport({ tag = '' } = {}) {
    const list = await reportableAssets();
    return formModal({
        title: 'Report an issue', submitLabel: 'Submit report', size: 'md',
        intro: 'Reporting a problem does not remove the equipment from you. IT will review it and keep you updated.',
        fields: [
            { name: 'tag', label: 'Equipment', type: 'select', required: true, value: tag, options: sel('Select equipment', list, (a) => a.tag, (a) => a.name + ' · ' + a.tag) },
            { name: 'category', label: 'What happened?', type: 'select', required: true, options: sel('Select a category', ISSUE_CATEGORIES, (c) => c, (c) => c) },
            { name: 'urgency', label: 'How urgent is it?', type: 'select', required: true, value: 'Normal', options: URGENCIES.map((u) => ({ value: u, label: u })) },
            { name: 'observed', label: 'Date you noticed it', type: 'date', required: true, max: TODAY, value: TODAY },
            { name: 'description', label: 'Description', type: 'textarea', required: true, maxlength: 400, rows: 3, help: 'What happened, and what were you doing when it happened?' },
        ],
        onSubmit: (v) => createIncident({ assetId: v.tag, type: issueType(v.category), severity: issueSeverity(v.urgency), description: '[' + v.category + (v.observed !== TODAY ? ', noticed ' + v.observed : '') + '] ' + v.description }),
    }).result;
}

export function openDispute(a) {
    return formModal({
        title: 'Dispute handover', submitLabel: 'Send to IT', size: 'sm', intro: 'Tell IT what is wrong with ' + a.name + ' (' + a.tag + '), for example it was not received, is the wrong item, or has missing accessories.',
        fields: [{ name: 'note', label: 'What is wrong?', type: 'textarea', required: true, maxlength: 300, rows: 3 }],
        onSubmit: (v) => disputeAssignment(a.id, v.note),
    }).result;
}

export function openAssetDetails(a) {
    const specs = Object.entries(a.specs || {});
    return openModal({ title: a.name, size: 'md', body: h('div', {},
        h('div', { class: 'product-detail mb-3' }, productImageFor(a.productId, { size: 'xl', eager: true }),
            h('div', { class: 'product-detail__body' }, details([['Asset tag', h('span', { class: 'mono', text: a.tag })], ['Brand', a.brand], ['Model', a.model || null], ['Category', a.category], ['Serial number', h('span', { class: 'mono', text: a.serial })], ['Assignment', a.kind], ['Assigned on', fmtDate(a.startDate)],
                ['Return by', a.expectedReturn ? fmtDate(a.expectedReturn) : 'No return date'], ['Condition', a.condition || null], ['Receipt', a.acknowledged ? 'Acknowledged on ' + fmtDate(a.acknowledgedAt || a.startDate) : a.disputed ? 'Disputed' : 'Not yet acknowledged']]))),
        specs.length ? h('div', {}, h('h3', { class: 'panel__title mt-3', text: 'Technical specifications' }), details(specs)) : null) });
}
