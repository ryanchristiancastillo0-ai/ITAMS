/* Modal forms for the maintenance pages. Each resolves with the service result, or null if cancelled. */
import { h } from '../../../core/dom.js';
import { formModal } from '../../../core/form.js';
import { createIncident, incidentFormData, startIncident, TYPES as INCIDENT_TYPES, SEVERITIES } from '../../../services/incidentService.js';
import { createRepair, repairFormData, updateRepair, completeRepair, TYPES as REPAIR_TYPES, PROGRESS } from '../../../services/repairService.js';
import { proposeRetirement, retirementFormData, completeRetirement, REASONS, METHODS } from '../../../services/retirementService.js';
import { extendWarranty } from '../../../services/warrantyService.js';
import { fmtPeso } from '../../../core/ui.js';

const opts = (placeholder, list, label = (x) => x.name) => [{ value: '', label: placeholder }, ...list.map((x) => ({ value: x.id, label: label(x) }))];
const byName = (f) => Object.fromEntries(f.fields.map((x) => [x.name, x]));
const wide = (...fields) => fields.forEach((f) => { f.el.style.gridColumn = '1 / -1'; });
const swap = (f, options) => { f.input.replaceChildren(...options.map((o) => h('option', { value: o.value, text: o.label }))); };

export async function openIncidentForm({ assetId = '' } = {}) {
    const fd = await incidentFormData();
    const assetLocked = Boolean(assetId);
    const assetOptions = assetLocked && !fd.assets.some((a) => a.id === assetId)
        ? [{ value: assetId, label: assetId + ' (selected asset)' }, ...opts('Select an asset', fd.assets, (a) => a.label).slice(1)]
        : opts('Select an asset', fd.assets, (a) => a.label);
    const f = formModal({
        title: 'Report an incident', submitLabel: 'Report incident', size: 'md', intro: 'Log a fault, damage, software problem or loss. IT staff pick it up from the Incidents list.',
        fields: [
            { name: 'assetId', label: 'Asset', type: 'select', required: true, value: assetId, options: assetOptions, disabled: assetLocked, help: assetLocked ? 'Selected from context. To change it, close and open from the correct asset.' : '' },
            { name: 'type', label: 'Problem type', type: 'select', required: true, options: opts('Select a type', INCIDENT_TYPES.map((t) => ({ id: t, name: t }))) },
            { name: 'severity', label: 'Severity', type: 'select', required: true, value: 'Medium', options: SEVERITIES },
            { name: 'reportedBy', label: 'Reported by', type: 'select', required: true, options: opts('Select a person', fd.employees) },
            { name: 'description', label: 'What happened?', type: 'textarea', required: true, maxlength: 300, rows: 3 },
        ],
        onSubmit: (v) => createIncident(v),
    });
    wide(byName(f).description);
    return f.result;
}

export function openStartIncident(row, technicians) {
    return formModal({
        title: 'Assign ' + row.id, submitLabel: 'Assign', size: 'sm', intro: row.equipment + ' · ' + row.type + ' · ' + row.severity,
        fields: [{ name: 'techId', label: 'Technician', type: 'select', required: true, options: opts('Select a technician', technicians) }],
        onSubmit: (v) => startIncident(row.id, v.techId),
    }).result;
}

export async function openRepairForm({ assetId = '', incidentId = '', type = '', fault = '' } = {}) {
    const fd = await repairFormData();
    const assetLocked = Boolean(assetId);
    const incidentLocked = Boolean(incidentId);
    const assetOptions = assetLocked && !fd.assets.some((a) => a.id === assetId)
        ? [{ value: assetId, label: assetId + ' (selected asset)' }, ...opts('Select an asset', fd.assets, (a) => a.label).slice(1)]
        : opts('Select an asset', fd.assets, (a) => a.label);
    const f = formModal({
        title: type === 'Warranty claim' ? 'File a warranty claim' : 'New repair', submitLabel: type === 'Warranty claim' ? 'File claim' : 'Open repair', size: 'lg',
        intro: 'The asset becomes "Under Repair". If it is assigned, its assignment ends.',
        fields: [
            { name: 'assetId', label: 'Asset', type: 'select', required: true, value: assetId, options: assetOptions, disabled: assetLocked, help: assetLocked ? 'Selected from the incident/context. To change it, close and open from the correct asset.' : '' },
            { name: 'type', label: 'Repair type', type: 'select', required: true, value: type || 'Internal', options: REPAIR_TYPES },
            { name: 'vendorId', label: 'Vendor / supplier', type: 'select', required: true, options: opts('Select a vendor', fd.vendors) },
            { name: 'incidentId', label: 'Related incident', type: 'select', value: incidentId, options: [], disabled: incidentLocked, help: incidentLocked ? 'Linked to the selected incident.' : '' },
            { name: 'estimate', label: 'Estimated cost (₱)', type: 'number', min: 0, step: '0.01' },
            { name: 'expectedDate', label: 'Expected back', type: 'date', min: fd.today },
            { name: 'fault', label: 'Fault description', type: 'textarea', required: true, maxlength: 300, rows: 3, value: fault },
        ],
        onSubmit: (v) => createRepair({ ...v, incidentId: v.incidentId || '' }),
    });
    const x = byName(f);
    const wa = () => { const a = fd.assets.find((y) => y.id === x.assetId.get()); return a ? a.warrantyEnd : ''; };
    const sync = () => {
        x.vendorId.el.hidden = x.type.get() === 'Internal';
        const list = fd.incidents.filter((i) => i.assetId === x.assetId.get());
        if (incidentLocked) {
            const selected = list.find((i) => i.id === incidentId) || (incidentId ? { id: incidentId, label: incidentId + ' (selected incident)' } : null);
            swap(x.incidentId, selected ? [{ value: selected.id, label: selected.label || selected.id }] : opts('None', list, (i) => i.label));
            x.incidentId.set(incidentId);
            x.incidentId.el.hidden = false;
        } else {
            swap(x.incidentId, opts('None', list, (i) => i.label));
            x.incidentId.set(list.some((i) => i.id === incidentId) ? incidentId : '');
            x.incidentId.el.hidden = list.length === 0;
        }
        x.type.input.title = wa() ? 'Warranty ends ' + wa() : '';
    };
    x.assetId.input.addEventListener('change', sync); x.type.input.addEventListener('change', sync);
    wide(x.fault);
    sync();
    return f.result;
}

export function openRepairUpdate(d) {
    const r = d.repair;
    const f = formModal({
        title: 'Update ' + r.id, submitLabel: 'Save update', size: 'md', intro: d.row.equipment + ' · ' + d.row.tag,
        fields: [
            { name: 'status', label: 'Status', type: 'select', required: true, value: r.status, options: PROGRESS },
            { name: 'expectedDate', label: 'Expected back', type: 'date', value: r.expectedDate || '' },
            { name: 'estimate', label: 'Estimated cost (₱)', type: 'number', min: 0, step: '0.01', value: r.estimate },
            { name: 'note', label: 'Progress note', type: 'textarea', maxlength: 200, rows: 2, help: 'Required when waiting for parts: say which part.' },
        ],
        onSubmit: (v) => updateRepair(r.id, v),
    });
    wide(byName(f).note);
    return f.result;
}

export function openCompleteRepair(d) {
    const f = formModal({
        title: 'Close out ' + d.row.id, submitLabel: 'Complete repair', size: 'md', intro: d.row.equipment + ' (' + d.row.tag + '). Estimate was ' + fmtPeso(d.row.estimate) + '.',
        fields: [
            { name: 'outcome', label: 'Outcome', type: 'select', required: true, value: 'Repaired', options: ['Repaired', 'Unrepairable'] },
            { name: 'finalCost', label: 'Final cost (₱)', type: 'number', required: true, min: 0, step: '0.01', value: d.row.estimate || 0, help: 'Enter 0 for a warranty or free repair.' },
            { name: 'conditionAfter', label: 'Condition now', type: 'select', required: true, value: 'Good', options: ['New', 'Good', 'Fair', 'Poor'] },
            { name: 'locationId', label: 'Store at', type: 'select', required: true, options: opts('Select a location', d.locations) },
            { name: 'notes', label: 'Notes', type: 'textarea', maxlength: 200, rows: 2, help: 'Required if it cannot be repaired.' },
        ],
        onSubmit: (v) => completeRepair(d.row.id, v),
    });
    const x = byName(f);
    const sync = () => { const ok = x.outcome.get() === 'Repaired'; x.conditionAfter.el.hidden = !ok; x.locationId.el.hidden = !ok; };
    x.outcome.input.addEventListener('change', sync); wide(x.notes); sync();
    return f.result;
}

export async function openRetirementForm({ assetId = '' } = {}) {
    const fd = await retirementFormData();
    const assetLocked = Boolean(assetId);
    const assetOptions = assetLocked && !fd.assets.some((a) => a.id === assetId)
        ? [{ value: assetId, label: assetId + ' (selected asset)' }, ...opts('Select an asset', fd.assets, (a) => a.label).slice(1)]
        : opts('Select an asset', fd.assets, (a) => a.label);
    const f = formModal({
        title: 'Propose retirement', submitLabel: 'Propose retirement', size: 'md', intro: 'An administrator must approve it before the equipment is disposed of. Assigned equipment must be returned first.',
        fields: [
            { name: 'assetId', label: 'Asset', type: 'select', required: true, value: assetId, options: assetOptions, disabled: assetLocked, help: assetLocked ? 'Selected from context. To change it, close and open from the correct asset.' : '' },
            { name: 'reason', label: 'Reason', type: 'select', required: true, options: opts('Select a reason', REASONS.map((r) => ({ id: r, name: r }))) },
            { name: 'method', label: 'Disposal method', type: 'select', required: true, options: opts('Select a method', METHODS.map((r) => ({ id: r, name: r }))) },
            { name: 'notes', label: 'Notes', type: 'textarea', maxlength: 200, rows: 2, help: 'Required when the reason is "Damaged".' },
        ],
        onSubmit: (v) => proposeRetirement(v),
    });
    const x = byName(f);
    const hint = h('div', { class: 'field__help' });
    x.assetId.el.append(hint);
    const sync = () => { const a = fd.assets.find((y) => y.id === x.assetId.get()); hint.textContent = a ? 'Estimated book value: ' + fmtPeso(a.bookValue) : ''; };
    x.assetId.input.addEventListener('change', sync); wide(x.notes); sync();
    return f.result;
}

export function openCompleteRetirement(d) {
    const f = formModal({
        title: 'Complete ' + d.row.id, submitLabel: 'Complete retirement', size: 'md',
        intro: d.row.equipment + ' (' + d.row.tag + ') will be marked Retired · ' + d.row.method + '. This cannot be undone.',
        fields: [
            { name: 'dataWiped', label: 'Data was securely removed from this device', type: 'checkbox', value: false },
            { name: 'certificateRef', label: 'Data-removal certificate / ticket no.', maxlength: 40, placeholder: 'e.g. DW-2026-0045' },
            { name: 'notes', label: 'Notes', type: 'textarea', maxlength: 200, rows: 2 },
        ],
        onSubmit: (v) => completeRetirement(d.row.id, v),
    });
    const x = byName(f);
    x.dataWiped.el.hidden = !d.row.dataBearing; x.certificateRef.el.hidden = !d.row.dataBearing; wide(x.notes);
    return f.result;
}

export function openExtendWarranty(row) {
    return formModal({
        title: 'Extend warranty', submitLabel: 'Extend warranty', size: 'sm', intro: row.tag + ' · ' + row.equipment + ' · currently ends ' + row.warrantyEnd,
        fields: [
            { name: 'newEnd', label: 'New end date', type: 'date', required: true, min: row.warrantyEnd },
            { name: 'reference', label: 'Contract / reference no.', required: true, maxlength: 40 },
        ],
        onSubmit: (v) => extendWarranty(row.tag, v),
    }).result;
}
