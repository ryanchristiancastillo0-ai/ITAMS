/* Shared Edit Asset dialog for the Individual Assets list and asset detail page. */
import { formModal } from '../../../core/form.js';
import { toast } from '../../../core/toast.js';
import { updateAsset } from '../../../services/inventoryService.js';

/**
 * row: { id (raw asset tag), serial, condition, department, location }
 * facets: { conditions, departments, locations } from assetFacets()
 * Resolves true when saved, false when cancelled or unchanged.
 */
export async function openAssetEdit(row, facets) {
    const withValue = (options, value) => (value && !options.includes(value) ? [value, ...options] : options);
    const rawId = row.id || row.tag;
    const f = formModal({
        title: 'Edit asset',
        submitLabel: 'Save changes',
        size: 'md',
        intro: 'Update asset information and condition. Availability status is controlled by assignments, repairs, loss reports and retirement workflows.',
        fields: [
            { name: 'serial', label: 'Serial number', maxlength: 100, value: row.serial || '' },
            { name: 'condition', label: 'Condition', type: 'select', required: true, value: row.condition || 'Good', options: withValue(facets.conditions || [], row.condition).map((v) => ({ value: v, label: v })) },
            { name: 'department', label: 'Owning department', type: 'select', required: true, value: row.department, options: withValue(facets.departments || [], row.department).map((v) => ({ value: v, label: v })) },
            { name: 'location', label: 'Current location', type: 'select', required: true, value: row.location || 'Unknown', options: withValue(facets.locations || [], row.location).map((v) => ({ value: v, label: v })) },
        ],
        onSubmit: (v) => updateAsset(rawId, v),
    });
    if (await f.result) {
        toast('Asset updated.');
        return true;
    }
    return false;
}
