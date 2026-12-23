# Role Permissions — ITAMS

Single source of truth: `config/permissions.php` (capability → roles). `config/roles.php` defines the three roles.
The same list is sent to the browser as `ctx.caps`; every page route and API endpoint enforces it server-side.

## Roles

| Role | Label | Portal | Home |
|------|-------|--------|------|
| `admin` | Administrator | `/admin` | `/admin/dashboard` |
| `it_staff` | IT Staff | `/it-staff` | `/it-staff/dashboard` |
| `employee` | Employee | `/employee` | `/employee/dashboard` |

## Permission Matrix

| Function | Administrator | IT Staff | Employee |
|----------|:-------------:|:--------:|:--------:|
| Administrator Dashboard | YES | NO | NO |
| IT Staff Dashboard | NO | YES | NO |
| Employee Dashboard | NO | NO | YES |
| Inventory / Product Catalog | YES | YES | NO |
| Asset Operations (assign, transfer, return) | YES | YES | NO |
| Maintenance / Repairs / Incidents | YES | YES | NO |
| Requests (review, approve) | YES | YES | NO |
| Operational Reports | YES | YES | NO |
| User Management (accounts, roles, status) | YES | NO | NO |
| Create / Edit / Deactivate Accounts | YES | NO | NO |
| Assign Roles / Change Permissions | YES | NO | NO |
| Administrative Password Reset | YES | NO | NO |
| Employee Directory (view) | YES | YES | NO |
| Employee Directory (manage records) | YES | NO | NO |
| View Employee Details | YES | YES | OWN |
| View Assigned Equipment | YES | YES | OWN |
| Assign Equipment | YES | YES | NO |
| Department Management | YES | NO | NO |
| Location Management | YES | NO | NO |
| IT Clearance (verify) | YES | YES | NO |
| IT Clearance (initiate / approve) | YES | NO | NO |
| Audit Logs | YES | NO | NO |
| System Settings | YES | NO | NO |
| Personal Profile | YES | YES | YES |
| Edit Own Permitted Fields | YES | YES | YES |
| Change Own Password | YES | YES | YES |
| Personal Notifications | YES | YES | YES |
| Personal Settings | YES | YES | YES |
| Submit Own Requests | YES | YES | YES |

**OWN** = only the employee's own record.

## Module A — User Management (Administrator only)

Capability: `users.manage`

Responsibility: manage system login accounts and administrative access.

- Create user account — links an active employee to a role
- View user account
- Edit user account
- Assign role — Administrator, IT Staff, Employee
- Change account status — activate / deactivate
- Administrative password reset
- Existing account administration actions

Navigation path: **Administration → User Management** (`/admin/system/users`)

## Module B — Employee Directory (Administrator + IT Staff)

Capability: `employees.directory.view` (view) / `employees.manage` (administrator-only write)

Responsibility: provide employee information for organizational and equipment operations.

| Capability | Administrator | IT Staff | Employee |
|------------|:-------------:|:--------:|:--------:|
| View employee information | YES | YES | OWN |
| Manage employee records | YES | NO | NO |
| Search / filter employees | YES | YES | NO |
| View assigned equipment | YES | YES | OWN |
| View clearance information | YES | YES | OWN |

Navigation path: **Directory → Employee Directory** (`/admin/organization/employees`, `/it-staff/organization/employees`)

IT Staff see read-only employee identity and organizational information:
- Employee ID, avatar, full name, department, position, work email, employment status, assigned equipment, clearance information

**IT Staff Actions column**: each employee row shows a read-only "View" link to the employee detail page (`/it-staff/organization/employees/{id}`). This lets IT Staff verify an employee's name and details when someone requests equipment — without any edit, deactivate, or manage permissions. IT Staff do not see Edit, Deactivate, Reactivate, or Start Clearance actions.

IT Staff do **not** see:
- Password hashes, password reset tokens, authentication secrets, session identifiers

## Employee Self-Service (Employee role)

- My Assets, My Requests, Return Requests, Report an Issue, My Clearance
- Notifications, Personal Profile, Personal Settings, Change Own Password

Employees cannot see the organization-wide Employee Directory or User Management.

## Database Entities

`employees` and `users` are separate tables:

- `employees` — id, name, department_id, position, email, status, hire_date, avatar_url
- `users` — id, employee_id (FK → employees.id), email, role_id, status, password_hash, last_login_at

IT Staff can view employee directory information without touching login accounts.

## Enforcement

- Page routes: `PortalGuard` checks sign-in, portal match, and capability (403 / redirect to login)
- API endpoints: `SessionAuthorizer::authorize($capability)` throws `ForbiddenException` → HTTP 403
- Unauthenticated: HTTP 401
- No frontend-only guards: hidden HTML, disabled buttons, and JS checks are UX only; the server is the authority
