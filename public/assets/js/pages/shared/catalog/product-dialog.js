/* Shared Add/Edit Product Model dialog used by Product Catalog and inventory pages. */
import { h } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { formModal, FormError } from '../../../core/form.js';
import { toast } from '../../../core/toast.js';
import { productFormData, saveProduct, refreshReference } from '../../../services/catalogService.js';
import { SPEC_TEMPLATES } from '../../../config/specTemplates.js';

/** Specification editor: template fields for the category plus custom name/value rows. */
function specsEditor() {
    const box = h('fieldset', { class: 'specs' }, h('legend', { class: 'specs__legend', text: 'Technical specifications' }));
    const fixed = h('div', { class: 'specs__fixed' });
    const custom = h('div', { class: 'specs__custom' });
    const addBtn = h('button', { type: 'button', class: 'btn btn-light btn-sm specs__add', onclick: () => addRow('', '') }, icon('plus', 14), 'Add specification');
    box.append(fixed, custom, addBtn);
    let templateInputs = [];

    function addRow(k, v) {
        const key = h('input', { class: 'form-control', placeholder: 'Name', 'aria-label': 'Specification name', maxlength: 40, value: k });
        const val = h('input', { class: 'form-control', placeholder: 'Value', 'aria-label': 'Specification value', maxlength: 80, value: v });
        const row = h('div', { class: 'specs__row' }, key, val, h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove specification', onclick: () => row.remove() }, icon('x', 16)));
        custom.append(row);
        if (!k && !v) { key.focus(); }
    }
    function setCategory(categoryName) {
        const keep = collect(true);
        const tpl = SPEC_TEMPLATES[categoryName] || [];
        fixed.replaceChildren();
        templateInputs = tpl.map((name) => {
            const input = h('input', { class: 'form-control', 'aria-label': name, maxlength: 80, value: keep[name] || '' });
            fixed.append(h('label', { class: 'specs__item' }, h('span', { class: 'field__label', text: name }), input));
            return { name, input };
        });
    }
    function collect(silent = false) {
        const out = {};
        templateInputs.forEach((t) => { if (t.input.value.trim()) { out[t.name] = t.input.value.trim(); } });
        custom.querySelectorAll('.specs__row').forEach((r) => {
            const [k, v] = r.querySelectorAll('input');
            const name = k.value.trim(), value = v.value.trim();
            if (!name && !value) { return; }
            if (!silent) {
                if (!name) { throw new FormError({}, 'Give each custom specification a name.'); }
                if (name in out) { throw new FormError({}, 'Specification names must be unique: “' + name + '”.'); }
            }
            if (name) { out[name] = value; }
        });
        return out;
    }
    return { el: box, setCategory, collect, addRow, seed(specs, categoryName) {
        const tpl = SPEC_TEMPLATES[categoryName] || [];
        Object.entries(specs).forEach(([k, v]) => { if (!tpl.includes(k)) { addRow(k, v); } });
        setCategory(categoryName);
        templateInputs.forEach((t) => { if (specs[t.name]) { t.input.value = specs[t.name]; } });
    } };
}

const CUSTOM_BRAND = '__custom__';
const BRAND_GROUPS = [
    { match: ['laptop', 'notebook', 'computer'], options: ['Dell', 'HP', 'Lenovo', 'Acer', 'ASUS', 'Apple', 'MSI', 'Microsoft', 'Samsung'] },
    { match: ['desktop', 'pc', 'workstation'], options: ['Dell', 'HP', 'Lenovo', 'Acer', 'ASUS', 'Apple', 'MSI'] },
    { match: ['monitor', 'display', 'screen'], options: ['Dell', 'HP', 'Samsung', 'LG', 'Acer', 'ASUS', 'Lenovo', 'AOC', 'ViewSonic'] },
    { match: ['printer', 'scanner', 'copier', 'ink', 'toner'], options: ['HP', 'Canon', 'Epson', 'Brother', 'Xerox'] },
    { match: ['network', 'router', 'switch', 'wifi', 'wi-fi', 'access point', 'modem'], options: ['Cisco', 'TP-Link', 'D-Link', 'Ubiquiti', 'MikroTik', 'Netgear', 'Huawei'] },
    { match: ['phone', 'tablet', 'mobile'], options: ['Apple', 'Samsung', 'Huawei', 'Xiaomi', 'OPPO', 'vivo', 'realme'] },
    { match: ['peripheral', 'keyboard', 'mouse', 'headset', 'accessor', 'webcam', 'speaker'], options: ['Logitech', 'Microsoft', 'Dell', 'HP', 'Razer', 'Anker', 'JBL'] },
    { match: ['storage', 'drive', 'ssd', 'hdd', 'memory', 'flash'], options: ['Seagate', 'Western Digital', 'Kingston', 'Samsung', 'SanDisk', 'Crucial'] },
    { match: ['projector', 'av', 'camera', 'audio', 'video'], options: ['Epson', 'BenQ', 'Sony', 'LG', 'Samsung', 'Canon'] },
    { match: ['software', 'license'], options: ['Microsoft', 'Adobe', 'Google', 'Autodesk'] },
    { match: ['office', 'consumable', 'supply', 'paper', 'furniture'], options: ['Generic', 'Double A', 'Pilot', 'HP', 'Epson', 'Canon'] },
];
const BRAND_FALLBACK = ['Generic', 'Dell', 'HP', 'Lenovo', 'Acer', 'ASUS', 'Samsung', 'Canon', 'Epson', 'Apple'];

function brandsForCategory(categoryName) {
    const name = ` ${String(categoryName || '').toLowerCase()} `;
    const group = BRAND_GROUPS.find((g) => g.match.some((m) => name.includes(m)));
    return group ? group.options : BRAND_FALLBACK;
}
function brandOptions(categoryName) {
    return [
        { value: '', label: 'Select a brand' },
        ...brandsForCategory(categoryName).map((b) => ({ value: b, label: b })),
        { value: CUSTOM_BRAND, label: 'Custom brand…' },
    ];
}

/**
 * Open the product dialog. `row` is a Product Catalog row ({ raw, locked }) to edit, or null to add.
 * Resolves true when a product was saved, false when cancelled.
 */
export async function openProductForm(row = null) {
    const formData = await productFormData();
    const editing = row ? row.raw : null;
    const tracking = editing ? editing.tracking : null;
    const cats = formData.categories.filter((c) => (c.active || (editing && c.id === editing.categoryId)) && (!row || !row.locked || c.tracking === tracking));
    const specs = specsEditor();

    const initialCat = editing ? editing.categoryId : '';
    const initialCatName = ((cats.find((c) => c.id === initialCat) || {}).name) || '';
    const initialBrand = editing ? String(editing.brand || '').trim() : '';
    const initialBrandList = brandsForCategory(initialCatName);
    const initialBrandIsCustom = !!initialBrand && !initialBrandList.includes(initialBrand);

    const f = formModal({
        title: editing ? 'Edit product model' : 'Add product model', submitLabel: editing ? 'Save changes' : 'Add product', size: 'lg',
        fields: [
            { name: 'categoryId', label: 'Category', type: 'select', required: true, value: initialCat, options: [{ value: '', label: 'Select a category' }, ...cats.map((c) => ({ value: c.id, label: c.name }))],
              help: row && row.locked ? 'This product already has inventory, so its tracking type is fixed. Only categories with the same tracking type are offered.' : '' },
            { name: 'name', label: 'Product name', required: true, maxlength: 80, value: editing && editing.name },
            { name: 'brand', label: 'Brand', type: 'select', required: true, value: initialBrandIsCustom ? CUSTOM_BRAND : (initialBrand || ''), options: brandOptions(initialCatName) },
            { name: 'brandCustom', label: 'Custom brand', maxlength: 40, value: initialBrandIsCustom ? initialBrand : '', placeholder: 'Enter brand name', help: 'Use this when the brand is not in the list.' },
            { name: 'modelNumber', label: 'Model number', maxlength: 40, value: editing && editing.modelNumber },
            { name: 'unit', label: 'Unit of measurement', required: true, maxlength: 20, value: editing && editing.tracking === 'quantity' ? editing.unit : '', help: 'For example: Bottle, Ream, Piece, Box.' },
            { name: 'minStock', label: 'Minimum stock', type: 'number', min: 0, max: 100000, integer: true, value: editing && editing.minStock !== undefined ? editing.minStock : 0 },
            { name: 'unitCost', label: 'Unit cost (₱)', type: 'number', min: 0, max: 100000000, step: '0.01', value: editing ? editing.unitCost : '' },
            { name: 'warrantyMonths', label: 'Warranty (months)', type: 'number', min: 0, max: 120, integer: true, value: editing ? editing.warrantyMonths : 12 },
            { name: 'dataBearing', label: 'Data-bearing device (needs data removal before disposal)', type: 'checkbox', value: editing && editing.dataBearing },
        ],
        extra: specs.el,
        onSubmit: async (v) => {
            const brand = v.brand === CUSTOM_BRAND ? String(v.brandCustom || '').trim() : String(v.brand || '').trim();
            if (!brand) { throw new FormError({ [v.brand === CUSTOM_BRAND ? 'brandCustom' : 'brand']: 'Select a brand or enter a custom brand.' }); }
            if (brand.length > 40) { throw new FormError({ [v.brand === CUSTOM_BRAND ? 'brandCustom' : 'brand']: 'Brand must be 40 characters or fewer.' }); }
            const values = { ...v, brand, specs: specs.collect() };
            delete values.brandCustom;
            if (values.unitCost === null) { values.unitCost = 0; }
            await saveProduct(values, editing ? editing.id : null);
        },
    });
    const byName = Object.fromEntries(f.fields.map((x) => [x.name, x]));
    const quantityOnly = ['unit', 'minStock'], individualOnly = ['warrantyMonths', 'dataBearing'];
    function syncBrandOptions() {
        const c = cats.find((x) => x.id === byName.categoryId.get());
        const dn = c ? c.name : '';
        const list = brandsForCategory(dn);
        const current = byName.brand.get();
        const keep = current && current !== CUSTOM_BRAND && list.includes(current) ? current : (current === CUSTOM_BRAND ? CUSTOM_BRAND : '');
        const select = byName.brand.input;
        select.replaceChildren(...brandOptions(dn).map((o) => {
            const opt = document.createElement('option');
            opt.value = o.value;
            opt.textContent = o.label;
            return opt;
        }));
        select.value = keep;
        byName.brandCustom.el.hidden = byName.brand.get() !== CUSTOM_BRAND;
    }
    function sync() {
        const c = cats.find((x) => x.id === byName.categoryId.get());
        const t = c ? c.tracking : null;
        quantityOnly.forEach((n) => { byName[n].el.hidden = t !== 'quantity'; });
        individualOnly.forEach((n) => { byName[n].el.hidden = t !== 'individual'; });
        specs.el.hidden = t !== 'individual';
        specs.setCategory(c ? c.name : '');
        syncBrandOptions();
    }
    byName.categoryId.input.addEventListener('change', sync);
    byName.brand.input.addEventListener('change', () => { byName.brandCustom.el.hidden = byName.brand.get() !== CUSTOM_BRAND; });
    if (editing) { const c = cats.find((x) => x.id === editing.categoryId); specs.seed(editing.specs || {}, c ? c.name : ''); }
    sync();
    if (await f.result) {
        try { await refreshReference(); } catch (e) { /* catalog list still reloads from the API; inventory refreshes on next load */ }
        toast(editing ? 'Product updated.' : 'Product added.');
        return true;
    }
    return false;
}
