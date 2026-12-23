# Employee profile avatars

Vanilla PHP + vanilla JS. No Composer, no frontend libraries, no external placeholder service.

## Source of truth

`employees.avatar_url VARCHAR(500) NULL` (migration `034_add_employee_avatar_url.sql`).

- One avatar per employee (not per user account). Users link to employees through `users.employee_id`, so the employee
  directory, user management, the signed-in topbar, the profile page, the settings page and APIs all resolve the same value.
- `NULL` means "no picture". The UI renders the local silhouette placeholder; the placeholder URL is **never** stored in the
  database and APIs return `avatarUrl: null`.
- Administrators are never assigned dummy images: the admin employee record stays `NULL` and displays the placeholder.
- Editing an employee (`PUT /api/employees/{id}`) never touches `avatar_url`; an existing/uploaded URL is preserved.
- No upload feature exists yet; the component is ready for one later (same source of truth).

## Database migration (applied)

```
php bin/migrate.php
```
Creates the column (`034_add_employee_avatar_url`, batch 8). Down: `ALTER TABLE employees DROP COLUMN avatar_url`.
The SQLite test fixture mirrors the column for offline tests. Existing employees/users IDs and relationships are untouched.

## Demo avatar seeder

`database/seeders/EmployeeAvatarSeeder.php` is a supplemental, idempotent seeder for **development/demo data only**:

- Loads the seeded demo IDs + e-mails from `database/seeders/data/employees.json`.
- Assigns from the 40-URL dummy pool deterministically by sorted seeded employee id (`pool[seed index]`), so re-running never
  changes an assigned avatar and assignments are distinct (39 eligible records → 39 distinct URLs).
- Only roles `it_staff` and `employee` whose database record matches a seeded demo record (id + e-mail) are eligible.
- `admin` employees are skipped (identified by `users.role_id` via the database relationship, not hardcoded e-mails/IDs).
- Existing non-empty `avatar_url` values are preserved (never overwritten).
- Non-demo employees and employees without a login account are skipped. No users/employees are created.
- Refuses to run when `APP_ENV=production`.
- Prints a summary: users discovered, employees discovered, eligible records, administrators skipped, existing avatars
  preserved, new avatars assigned, records skipped, errors.

Run it against an existing database (also runs at the end of a full `php bin/seed.php` fresh seed):

```
php bin/seed.php --only=EmployeeAvatarSeeder
```

Result on the current development database:
`Users 40 · Employees 40 · Eligible 39 · Administrators skipped 1 · Existing preserved 0 · New assigned 39 · Skipped 0 · Errors 0`.
Running it again: existing preserved 39, new assigned 0.

Verify:

```sql
SELECT u.role_id, COUNT(*) AS total,
       SUM(CASE WHEN e.avatar_url IS NOT NULL AND TRIM(e.avatar_url) <> '' THEN 1 ELSE 0 END) AS with_avatar
FROM employees e LEFT JOIN users u ON u.employee_id = e.id GROUP BY u.role_id;

SELECT id, name, avatar_url FROM employees WHERE id IN ('EMP-000001','EMP-000002','EMP-000003');
SELECT COUNT(DISTINCT avatar_url) FROM employees WHERE avatar_url IS NOT NULL;
```

## Reusable avatar component

### PHP (layouts, views, components)

```php
<?= renderAvatar($employee['avatarUrl'] ?? null, $employee['name'] ?? '', 'md', '', false) ?>
```

- `renderAvatar(?string $url, ?string $name = '', string $size = 'md', string $class = '', bool $eager = false): string`
- `avatar_html(...)` — same, returns HTML.
- `avatar_url_is_valid(?string $url): bool`
- `View::component('avatar', ['url' => ..., 'name' => ..., 'size' => 'md', 'class' => '', 'eager' => false])` also works
  (`app/Views/components/avatar.php` delegates to `avatar_html`).

Options: `url` (nullable; null/empty/invalid/whitespace falls back to placeholder automatically), `name` (accessible label
`"Name profile picture"`; empty name makes the placeholder decorative `aria-hidden`), `size`, extra CSS `class`,
`eager` (use `true` above the fold such as the topbar; otherwise native `loading="lazy"`).

### JavaScript (dynamic tables, modals, dropdowns, lists)

```js
import { createAvatar, personCell, avatarForEmployee, personInlineForEmployee } from '/assets/js/core/avatar.js';

container.append(createAvatar({ src: employee.avatarUrl, name: employee.name, size: 'md' }));
// Server/API rows:  personCell(employee.name, employee.id, employee.avatarUrl)  -> avatar + name + secondary line
// Demo/reference store rows (by employee id):
container.append(avatarForEmployee('EMP-000012', { size: 'sm' }));
container.append(personInlineForEmployee('Joshua Garcia', 'EMP-000002', 'sm'));
```

`createAvatar({ src, name, size, className, eager, decorative })`; `initAvatarFallbacks()` is called once from `main.js`
so PHP-rendered avatars also hide failed images through a global capture listener.

### Sizes and styling (`public/assets/css/avatar.css`)

`xs 24px · sm 28px · md 36px · lg 44px · xl 56px · 2xl 72px · 3xl 96px` (base `.avatar` = 36px). Circular (`border-radius: 50%`),
`object-fit: cover` / `object-position: center`, fixed 1:1 reserved dimensions (`width`/`height` attributes too), subtle border,
no animation. Dark theme switches the placeholder background via `[data-bs-theme="dark"]`.

### Local placeholder

- `public/assets/images/placeholders/avatar-default.svg` (light gray circle `#e5e7eb`, silhouette `#9ca3af`)
- `public/assets/images/placeholders/avatar-default-dark.svg` (dark tokens `#2a3544` / `#667286`)
- No text, initials, emoji, logos, gradients or photographs. The placeholder is painted as the avatar background immediately;
  the photo sits on top and is hidden if it fails, so a slow/broken image never shows a broken-image icon and never causes
  a retry loop or layout shift.

### Fallback & security rules

- `NULL`, undefined, missing property, `''`, whitespace, `/null`, `/undefined`, malformed URLs, `javascript:`, `data:`,
  non-HTTPS external URLs, protocol-relative URLs and `..` paths render only the silhouette (no `<img>`, no request).
- External URLs must be `https://`; local paths must start with a single `/`. `referrerpolicy="no-referrer"` is set on images;
  HTML is escaped in PHP and built with DOM APIs in JS (`alt=""` + labelled wrapper).
- Failed load (404/403/network/offline/invalid image) hides the image once and keeps the placeholder; valid database URLs are
  never overwritten because of a temporary network failure.
- No backend image fetching/proxy, no Base64 in the database, no timestamps on URLs (browser caching preserved).

## Where it is integrated

- Topbar account button (PHP `renderAvatar`, eager; admin shows placeholder)
- Employee directory table: avatar + name + position in the Employee column (ID column stays separate, sticky actions,
  bulk selection, pagination, filters, search preserved)
- Employee detail page header (xl avatar)
- User management table: avatar + name + employee ID
- Profile page summary (`xl`) and Settings → Account Information → Profile picture (`xl`)
- Assignment details (holder / contact person), Request details (requested by), Incident details (reported by / assigned to)
- API: `GET /api/employees`, `GET /api/employees/{id}` (`row.avatarUrl`, `employee.avatarUrl`), `GET /api/reference`
  (`employees[].avatarUrl`), user lookup + sign-in session identity (`avatarUrl`, rendered in topbar/profile/settings)
- Web Push/email templates and notification category icons are unchanged.

## Tests

```
php tests/verify_avatar.php
```
Covers placeholder assets/CSS, URL validation, PHP/JS component markup options, API/reference/auth avatar fields, preserving
an avatar on employee edit, and seeder admin exclusion / deterministic unique assignment / preservation / idempotency /
no-new-rows / production refusal. Playwright smoke checks cover the directory, user table, employee details, topbar, profile,
settings, placeholder fallback (invalid + failed URL), dark theme, and widths 360→1920.

## Limitations

- Dummy photos are arbitrary demo placeholders from the supplied `randomuser.me` URLs and are not matched to employee
  identity or personal characteristics; they require internet access to display (offline shows the local silhouette).
- Real production personnel should not be given dummy images (seeder is limited to seeded demo records and refuses production).
- No profile picture upload/change UI exists by design.
- Existing sessions cache `avatarUrl`; `Auth::user()` falls back to the database when the session predates this feature.
