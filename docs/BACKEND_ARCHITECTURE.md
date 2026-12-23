# Backend architecture, REST API and database setup

Vanilla PHP 8.3 and plain JavaScript. **No Composer packages and no npm packages.** Everything under `app/` and `database/src/` is hand-written and autoloaded by `app/autoload.php`.

## Status
| Area | State |
|---|---|
| Database: 26 MySQL migrations, 12 seeders + real seed data, migrate/seed commands | Built. **Not run on MySQL yet** (you run it; see below). Verified offline. |
| REST foundation: router, middleware (auth, CSRF), JSON errors, container, transactions, audit log, id generator | Built and tested |
| Auth: email + password sign-in, password hashing, throttling, session identity | Built and tested |
| Module: Departments, Locations, Categories, Suppliers, Products, Employees | Built, wired to the pages, tested in a real browser |
| Other modules (Inventory, Assets, Transactions, Maintenance, Requests, Reports, Users, Settings, Notifications) | **Not migrated yet.** Their pages still use the browser demo store (`services/store.js`). Next rounds. |

## Run it (MySQL 8.0.16 or newer)
```
1. Create an empty database and a user (any MySQL client):
     CREATE DATABASE itams CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
     CREATE USER 'itams_app'@'localhost' IDENTIFIED BY 'choose-a-password';
     GRANT ALL ON itams.* TO 'itams_app'@'localhost';
2. copy .env.example .env      then edit DB_* (and optionally SEED_PASSWORD)
3. php bin/migrate.php         creates the tables       (php bin/migrate.php status shows what ran)
4. php bin/seed.php            loads the real data and the demo accounts
5. php -S 127.0.0.1:8080 -t public public/index.php     (or use Herd/Apache pointing at public/)
6. Open http://127.0.0.1:8080/login
```
Other commands: `php bin/migrate.php rollback` (undo last batch), `php bin/migrate.php fresh --force` (drop all and rebuild), `php bin/seed.php --only=ProductSeeder,InventorySeeder`. `fresh` and `seed` refuse to run when `APP_ENV=production`.

**Signing in.** All 40 seeded accounts are in `database/seeders/data/users.json`. They share one password: `SEED_PASSWORD` from `.env`, or a random one that `bin/seed.php` prints once at the end. Admin: `adrian.mendoza@example.com`, IT Staff: `joshua.garcia@example.com`, Employee: `camille.reyes@example.com`. Only a bcrypt hash is stored. Change or remove these accounts before any real use.

**Database account.** `audit_logs` is meant to be append-only. For a hardened setup grant the app user `INSERT, SELECT` only on `audit_logs` and full rights on the other tables.

The password-free role buttons on the sign-in page are **off** by default. Set the server environment variable `ITAMS_DEMO=1` to bring them back for local demos only.

## Request flow
```
public/index.php  ->  /api/*  ->  ApiKernel  ->  Middleware (RequireAuthentication, VerifyCsrfToken)
                                              ->  Controller (thin)  ->  Service (rules, authorization, audit)
                                              ->  Repository interface  ->  Pdo repository  ->  MySQL
```
Everything else (pages) still goes through the existing `Router`/`PortalGuard`. Pages load their data from `/api` through `public/assets/js/services/api.js`, which adds the CSRF header, turns 422 responses into field errors, and sends the browser to `/login` on 401.

### API conventions
- JSON in, JSON out. Success: `{"data": ...}`. Failure: `{"error": "message", "fields": {"name": "message"}}`.
- Status codes: 200/201 ok, 401 not signed in, 403 not allowed, 404 not found, 405 wrong method, 409 a business rule said no, 419 missing/invalid CSRF token, 422 validation (with `fields`), 429 too many sign-in attempts, 500 unexpected (details go to the server log only).
- Every write sends `X-CSRF-Token` (the page provides it in `#itams-ctx`).

| Endpoint | Notes |
|---|---|
| `GET /api/auth/me` | who is signed in |
| `GET /api/reference` | departments, locations, employees, catalog (keeps not-yet-migrated pages in step with the database; e-mail addresses are hidden from roles without directory access) |
| `/api/departments`, `/form`, `/{id}`, `/{id}/active` | list (with counts), floors for the form, create, update, activate/deactivate |
| `/api/locations`, `/form`, `/{id}` | tree-ordered list, create, update, delete (refused while anything uses it) |
| `/api/categories`, `/api/suppliers`, `/api/products` (+ `/form`) | list, create, update, `/{id}/active` |
| `/api/employees`, `/facets`, `/summary`, `/form`, `/{id}`, `/{id}/active` | directory, KPIs, detail with equipment/history/shared items/clearances |

## SOLID in this code
| Principle | Where |
|---|---|
| Single responsibility | `JsonResponder` (output), `Errors` (collect field errors), `PdoIdGenerator` (ids), `PdoAuditLogger` (audit), `PdoTransactionManager` (all-or-nothing), one repository per aggregate, one service per module, controllers only translate HTTP |
| Open/closed | A new module adds files and one line in `routes/api.php` plus one binding in `app/bootstrap.php`; no existing class is edited. Same for seeders (`bin/seed.php`) |
| Liskov | Any `*RepositoryInterface` implementation can stand in for another (tests run the real services on SQLite; production uses MySQL) |
| Interface segregation | Small contracts in `app/Contracts` (`AuthorizerInterface`, `AuditLoggerInterface`, `IdGeneratorInterface`, `TransactionManagerInterface`, `ClockInterface`, `SessionGatewayInterface`, `PasswordHasherInterface`, one repository interface per module) |
| Dependency inversion | Services receive interfaces in their constructors; `Container` autowires them; **only `app/bootstrap.php` names concrete classes** |

### Add a module (example: Assets)
1. `app/Contracts/AssetRepositoryInterface.php`, `app/Repositories/PdoAssetRepository.php`
2. `app/Services/AssetService.php`: validation, rules, `$auth->authorize('inventory.view')`, `$tx->run(...)`, `$audit->record(...)`
3. `app/Http/Controllers/AssetController.php`
4. One `bind(...)` line in `app/bootstrap.php` and the routes in `routes/api.php`
5. Replace the page service in `public/assets/js/services/` with `api.get/post/put/patch` calls (keep the exported function names so pages need no changes)
6. Add checks to `tests/verify_backend.php`

## What was verified, and how
| Check | Result |
|---|---|
| `php -l` on every PHP file | 0 errors |
| `php database/tests/verify.php` | All 26 migrations parse; the real migrator runs and rolls back on fakes; every seed foreign key resolves (including department → floor); every seed column exists; every data file has a seeder |
| `php tests/verify_backend.php` (78 checks) | The real container, router, middleware, controllers, services and repositories run end to end on **SQLite**: auth 401/419/404/405, every module's create/update/deactivate/delete rules, counts and joins, duplicates, authorization 403, audit rows written with the right user, ids unique and continuing after seeded ids, transaction rollback when the audit write fails, sign-in (wrong password, unknown e-mail, no password, inactive employee, throttling) |
| Real browser (Chromium) against the real PHP app over HTTP, SQLite loaded with the real seed data | 29 checks pass: real sign-in, 7 migrated pages render database data, create department/employee through the dialogs, server field error shown on the form, server rule shown as a toast, data survives reload, employee role gets 403 on admin APIs, not-yet-migrated pages still render |
| All 83 page/role combinations, real sign-in, 1440 px | No error state, no stuck loader, no JavaScript error |

**Not tested: running the migrations and seeders, and the repositories' SQL, on a real MySQL server.** SQLite stood in for the API tests, so MySQL-specific behaviour (strict mode, JSON columns, CHECK constraints, foreign-key error codes) is unverified. If `migrate` or `seed` reports an error, send it over and it will be fixed. The browser suites live in the author's scratch folder, not in the project; only the PHP checks are in the repo.

## Known gaps (honest list)
- Non-migrated pages still write to the browser store. They read departments/locations/employees/catalog from the database copy (refreshed on each page load), so their dropdowns match, but their own records (assets, assignments, requests...) are still demo data that never reaches MySQL.
- Creating an employee does not create a sign-in account; there is no Users module yet (`users.manage`).
- No password reset or change flow yet (the pages exist; the backend does not).
- Sign-in throttling is per session (it stops a casual guesser, not a distributed attack). Add per-IP/per-account counters in a table when the Users module is built.
- `ITAMS_DEMO`, the config-based demo identities and `mock/seed.js` stay until the last module moves over; `database/seeders/export-demo-data.mjs` depends on `mock/seed.js` and should be retired with it (the JSON files then become the only source).
