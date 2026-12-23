/*
 * Product catalog: product models, categories, suppliers. Records are never deleted, only deactivated, so history stays intact.
 * Validation, rules and the audit trail live on the server (app/Services); this file only calls the API.
 */
import { api } from './api.js';
import { applyReference } from './store.js';

const enc = encodeURIComponent;
const save = async (base, body, id) => (id ? await api.put(base + '/' + enc(id), body) : await api.post(base, body)).id;

// ---------------- Products ----------------
export const listProducts = () => api.get('/products');
export const productFormData = () => api.get('/products/form');
/** values: { name, brand, modelNumber, categoryId, unit, minStock, unitCost, warrantyMonths, dataBearing, specs } */
export const saveProduct = (values, id = null) => save('/products', values, id);
export const setProductActive = (id, active) => api.patch('/products/' + enc(id) + '/active', { active });

// ---------------- Categories ----------------
export const listCategories = () => api.get('/categories');
export const saveCategory = (values, id = null) => save('/categories', { name: values.name, tracking: values.tracking }, id);
export const setCategoryActive = (id, active) => api.patch('/categories/' + enc(id) + '/active', { active });

// ---------------- Suppliers ----------------
export const listSuppliers = () => api.get('/suppliers');
export const saveSupplier = (values, id = null) => save('/suppliers', { name: values.name, contactPerson: values.contactPerson, email: values.email, phone: values.phone }, id);
export const setSupplierActive = (id, active) => api.patch('/suppliers/' + enc(id) + '/active', { active });

/** Sync the browser store's reference lists (products, categories, suppliers, employees, …) with the database. */
export async function refreshReference() { applyReference(await api.get('/reference')); }
