/* Departments and locations. Rules, validation and the audit trail live on the server (app/Services); this file only calls the API. */
import { api } from './api.js';

export const LOCATION_TYPES = ['Site', 'Floor', 'Room', 'Storage area'];

// ---------------- Departments ----------------
export const listDepartments = () => api.get('/departments');
export const departmentFormData = () => api.get('/departments/form');
export const saveDepartment = async (v, id = null) => {
    const body = { name: v.name, floorId: v.floorId || '' };
    return (id ? await api.put('/departments/' + encodeURIComponent(id), body) : await api.post('/departments', body)).id;
};
export const setDepartmentActive = (id, active) => api.patch('/departments/' + encodeURIComponent(id) + '/active', { active });

// ---------------- Locations ----------------
export const listLocations = () => api.get('/locations');
export const locationFormData = () => api.get('/locations/form');
export const saveLocation = async (v, id = null) => {
    const body = { name: v.name, type: v.type, parentId: v.parentId || '' };
    return (id ? await api.put('/locations/' + encodeURIComponent(id), body) : await api.post('/locations', body)).id;
};
export const removeLocation = (id) => api.del('/locations/' + encodeURIComponent(id));
