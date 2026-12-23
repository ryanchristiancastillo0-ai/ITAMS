/* Employees: directory records plus how much equipment each holds. Rules (for example "an employee who holds equipment cannot be deactivated") run on the server. */
import { api, ApiError } from './api.js';

export const STATUSES = ['Active', 'Inactive'];

const enc = encodeURIComponent;

export const listEmployees = () => api.get('/employees');
export const employeeFacets = () => api.get('/employees/facets');
export const employeeSummary = () => api.get('/employees/summary');
export const employeeFormData = () => api.get('/employees/form');

/** Everything for the detail page, or null when the employee does not exist. */
export async function getEmployee(id) {
    try { return await api.get('/employees/' + enc(id)); } catch (e) {
        if (e instanceof ApiError && e.status === 404) { return null; }
        throw e;
    }
}

export async function saveEmployee(v, id = null) {
    const body = { name: v.name, email: v.email, departmentId: v.departmentId, position: v.position, hireDate: v.hireDate };
    if (!id && v.password) {
        body.password = v.password;
        body.passwordConfirmation = v.passwordConfirmation;
    }
    return (id ? await api.put('/employees/' + enc(id), body) : await api.post('/employees', body)).id;
}

export const setEmployeeActive = (id, active) => api.patch('/employees/' + enc(id) + '/active', { active });
