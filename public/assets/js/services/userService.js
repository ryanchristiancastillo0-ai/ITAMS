/*
 * System accounts (admin only). An account links one employee to one role. Roles are independent of departments.
 * Rules, validation and the audit trail live on the server (app/Services/UserService.php); this file only calls the API.
 */
import { api } from './api.js';

export const ROLES = { admin: 'Administrator', it_staff: 'IT Staff', employee: 'Employee' };
export const STATUSES = ['Active', 'Inactive'];

export const listUsers = () => api.get('/users');
export const userSummary = () => api.get('/users/summary');
export const userFormData = (role = '') => {
    const q = role ? '?role=' + encodeURIComponent(role) : '';
    return api.get('/users/form' + q);
};

export const createUser = async (v) => (await api.post('/users', {
    employeeId: v.employeeId,
    role: v.role,
    password: v.password,
    passwordConfirmation: v.passwordConfirmation,
})).id;
export const updateUser = async (id, v) => {
    await api.put('/users/' + encodeURIComponent(id), { email: v.email, role: v.role });
};
export const setUserRole = async (id, role) => {
    await api.patch('/users/' + encodeURIComponent(id) + '/role', { role });
};
export const setUserActive = (id, active) => api.patch('/users/' + encodeURIComponent(id) + '/active', { active });
