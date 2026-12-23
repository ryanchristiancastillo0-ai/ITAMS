# View architecture

Every page has its own PHP view under `app/Views/pages/`. PHP owns the page structure (headings, panels, summary cards, tab lists, form frames, static buttons and links). JavaScript still owns data and behaviour: fetching, tables (`core/dataTable.js`), dialogs, charts, polling and live updates.

## Request flow
1. `routes/web.php` registers one GET route per page per portal from `config/pages.php`.
2. `PageController::app` runs `PortalGuard` (signed in, right portal, capability) and resolves the view from the trusted `views` map in `config/pages.php`. The URL never chooses a file. A page whose view is missing or malformed gets `pages/errors/500`; nothing is substituted.
3. `View::render($view, ...)` renders the page view into `layouts/app.php`. When `page` (the JS module name) is set, the layout wraps the view in `#page-root` (page header, loading panel, hidden `.page-body[data-server-rendered]`).
4. `public/assets/js/main.js` imports `pages/<module>.js` and calls `mount(body, { ctx, args })`. The module fills the PHP-rendered slots; when it finishes, the loading panel is removed and the body is shown.

## Structure
```
app/Views/
  layouts/        app.php, auth.php
  components/     sidebar, topbar, page-header, tabs, detail-frame, empty-state, password-field,
                  cards/ (kpi-strip, panel)
  pages/
    auth/         login, forgot, reset
    errors/       403, 404, 500
    admin/        dashboard.php, users/, departments/, locations/, audit-logs/
    it-staff/     dashboard.php
    employee/     dashboard.php, my-assets/, my-requests/ (index, create, show), return-requests/, report-issue/, my-clearance/
    shared/       inventory/, catalog/, organization/, transactions/, maintenance/, requests/, reports/, account/
```
Naming: `index.php` list, `show.php` detail, `create.php` separate creation page, `dashboard.php`. Creation and editing that happen in modals stay modals.

Shared pages are one view and one JS module served to both Admin and IT Staff; the role-specific parts (actions, columns, data scope) come from capabilities, checked in PHP where the structure differs (for example the Organization panel on Settings) and in the module.

## Slots (how PHP and JavaScript meet)
- `data-slot="name"` marks where a module puts content. Helpers in `pages/shared/components/ui-parts.js`: `fillPanel`, `fillKpis`, `fillTabs`, `fillDetail`.
- PHP components: `cards/panel` (titled panel, JS fills the body), `cards/kpi-strip` (labelled summary cards, JS fills values), `tabs` / `detail-frame` (tab list plus panels, wired by `hydrateTabs` in `core/tabs.js`), `empty-state`.
- A module must not call `root.replaceChildren(...)` over the whole page body except for a not-found/empty state. Its handlers are attached once per mount.

## Create a page
1. Add the page to `config/pages.php` (path, module, heading, trail, capability, portals) and its view to the `views` map.
2. Create the view in the right folder (`admin/`, `it-staff/`, `employee/` for role-only pages, `shared/` for pages several roles use).
3. Create `public/assets/js/pages/<module>.js` exporting `mount(root, { ctx, args })` that fills the view's slots.
4. Add it to `config/navigation.php` if it needs a sidebar entry. Authorization is the capability in the registry; hiding a link is not security.

## Connect a page to an API
Add or reuse a service in `public/assets/js/services/` (real endpoints use `services/api.js`, which sends the CSRF header) and call it from the module. Protected endpoints must authorize on the server independently; see `docs/BACKEND_ARCHITECTURE.md`.

See `docs/PAGE_MAP.md` for every page, view, module, service and capability.
