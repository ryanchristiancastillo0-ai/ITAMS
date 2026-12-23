# ITAMS role portals: status and production notes

Status labels: **COMPLETE** (built and verified as described), **PARTIAL** (works, with a stated gap), **NOT TESTED** (built, not verified), **BLOCKED**.

## Architecture
- One login (`/login`), one router, one role config (`config/roles.php`), one permission config (`config/permissions.php`), one page registry (`config/pages.php`), one navigation tree (`config/navigation.php`), one shared demo store (`services/store.js`, localStorage).
- Portals: `/admin/...`, `/it-staff/...`, `/employee/...`. `PortalGuard` checks sign-in, portal match, then capability (redirect to `/login`, 403 otherwise). Old role-less URLs redirect to the signed-in role's portal.
- Page modules live under `public/assets/js/pages/`: `admin/`, `it-staff/`, `employee/` (each with its own `components/`), and `shared/` (pages served to both Admin and IT Staff, with `shared/components/`).

## Verification (what was actually run)
| Area | Status | How |
|---|---|---|
| PHP lint, all files | COMPLETE | `php -l`, 0 errors |
| Server routing and guards, 3 roles | COMPLETE | Real `php -S` + curl: anonymous redirected to login; each role reaches its pages (200); other portals 403; unregistered pages 404; legacy URLs redirect; bad CSRF rejected; logout clears session |
| Service rules (assign, return, transfer, issuance, maintenance, organization) | COMPLETE | Node suites `svc_test`, `maint_test`, `org_test` against the real role/capability matrix |
| Cross-portal scenarios 1 to 5, ownership, denials, per-user notifications, dashboards, search, reports, settings | COMPLETE | `portal_test` (service level) |
| Every page mounts for every role allowed by the registry (122 mounts) and key dialogs open | COMPLETE | jsdom smoke test `portal_ui_test` |
| Real browser rendering and layout | COMPLETE | Chromium via Playwright (layout sweep of every page, three widths; API-backed pages sweep with real sign-in) |
| Responsive layout (phone/tablet) | COMPLETE | Layout sweep at 1440, 768 and 320 px: no overflow, no stretched panels |
| Print/CSV export in a browser | NOT TESTED | |
| Assignment "accessories" field | PARTIAL | Not in the data model; not offered |

## Business rules enforced in the services
- Retirement: IT Staff may propose; only Admin approves; the proposer cannot approve their own proposal.
- Clearance: only Admin starts, cancels and gives final approval; IT Staff verify items.
- Transfers: approver cannot be the requester.
- Stock-count adjustments: IT Staff propose, Admin approves.
- Employees: act only on their own assignments, requests, returns and issues; ownership is checked inside the service, not just the page.
- Admin cannot deactivate or demote their own account.

## Backend migration progress
See `docs/BACKEND_ARCHITECTURE.md`. Server-side now (real sign-in, CSRF, authorization, audit, transactions): **Auth, Departments, Locations, Categories, Suppliers, Products, Employees**. Still on the browser demo store, so the warning below still applies to them: Inventory/Assets, Assignments, Issuance, Transfers, Returns, Maintenance, Incidents, Retirement, Clearance, Requests, Reports, Users, Settings, Notifications, Audit.

## Production notes: server-side authorization (IMPORTANT)
The demo keeps its data in the browser, so **every check in `services/*.js` can be bypassed by anyone with DevTools**. The PHP layer protects only page access. For production:
1. Move every service mutation behind a PHP/API endpoint; keep the JS checks as UX only.
2. In each endpoint, load the user from the session (never from the request), call `Auth::can($cap)` using `config/permissions.php`, and re-check record ownership (`holderId`, `requesterId`, `reportedBy` equals the session user).
3. Enforce the rules above (no self-approval, admin-only approvals) in the endpoint and in the database transaction.
4. Replace the demo login (role picker) with real authentication, password hashing, session regeneration on login and rate limiting. CSRF tokens are already used on forms.
5. Write audit entries on the server; make the table append-only. Employee responses must exclude costs, suppliers, other people's records and internal notes.
6. Scope list endpoints (not just filter in the UI): an employee query returns only their rows.
7. Return 403 (or 404) from the API, never rely on hidden buttons.

## Known limits
- Unregistered portal pages return 404 rather than 403 (no leak of what exists).
- Cross-tab sync uses the `storage` event; two tabs editing the same record can still overwrite each other (demo only).
- Demo accounts have no passwords by design; no real credentials are stored.

## Layout correction (card stretching)
- **Root cause:** `.dash-grid` in `dashboard.css` used `align-items: stretch`, and dashboards put panels in two-up grid rows, so each row took the tallest panel's height and pushed the next row down. `.detail-grid` had the same default stretch. Not caused by Bootstrap `h-100`, fixed heights or JS.
- **Fix:** `.dash-grid` and `.detail-grid` use `align-items: start`; dashboards now use `columns(left, right)` (`.dash-col` vertical stacks), so each panel takes its own content height. KPI rows keep equal heights on purpose.
- **Narrow lists:** warranty and supply alerts use `.alert-row` (tag + name on top, metadata below, tag never wraps); lists are capped at 5 with "Showing 5 of N" and a real link to the full list. Work queue rows wrap on narrow widths.
- **Overflow:** `.main { overflow-x: clip }` stops invisible (closed) dropdown panels from creating page-level horizontal scroll.

## Table selection and bulk actions
- Opt in per table with `dataTable({ selection: { id, describe, singular, selectable?, actions } })`; state lives in `core/tableSelection.js`, the review/confirm/result flow in `core/bulkActions.js`. Selection is keyed by permanent record id, kept across pages and sort, and cleared when search or filters change.
- Every table that opts in gets **Export selected**. Real bulk actions: activate/deactivate for product models, categories, suppliers, employees (Admin) and user accounts (Admin); issue supplies (opens the standard issuance form, "Issue now" off by default); mark notifications read/unread.
- Bulk actions call the existing single-record service/API once per record, so each record is authorised, validated and audited by the same rules as a single click. Ineligible records are listed with a reason and never processed; per-record failures stay selected.
- Production: "select all matching" currently resolves in the browser because every list is fully loaded. If a list moves to server-side paging, send `{ filter snapshot, excluded ids }` to a bulk endpoint that re-applies the filter, authorisation and eligibility inside one transaction (with an idempotency key), instead of a list of ids.
- Not built on purpose: bulk approve/reject of requests, bulk assign/transfer of assets, bulk return processing, any bulk delete, and any edit of audit logs.
