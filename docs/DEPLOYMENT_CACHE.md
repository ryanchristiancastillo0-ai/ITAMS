# ITAMS Deployment and Cache Guide

ITAMS versions local CSS, JavaScript/ES modules and static images automatically from each file's
modification timestamp. The PHP-generated import map in the layouts maps every canonical module path
(`/assets/js/...`) to that module's own `?v=<filemtime>` URL, so changing a deeply nested module such as
`core/modal.js` changes its URL even when `main.js` is unchanged.

## InfinityFree / shared-hosting upload order

Upload in this order so a new HTML page never references an asset that is not on the server yet:

1. **Back up the current release first.** Keep a complete copy of the currently deployed files (or at
   least `public/assets/`, `public/sw.js`, `app/Core/helpers.php`, `app/Views/layouts/`, `public/index.php`
   and changed PHP files) until the new release has been verified and the rollback window has passed.
2. **Upload new/changed static assets first:** `public/assets/js/`, `public/assets/css/`,
   `public/assets/images/`, fonts and vendor files. Do not delete old asset files in the same upload;
   keep files that were removed/renamed available for at least one release cycle because open tabs and
   bookmarks can still request old paths.
3. **Upload PHP application files next:** `app/Core/helpers.php`, controllers, routes, `public/index.php`
   and other PHP changes.
4. **Upload views/layouts after the assets:** `app/Views/layouts/app.php`, `auth.php` and page views, so
   the new import map and `?v=` URLs are only emitted after the files they point to exist.
5. **Upload `public/sw.js` last.** Its version bump (`VERSION` in `public/sw.js`) activates the new
   service worker, removes obsolete `itams-*` caches after activation, and offers the existing update
   prompt. `/app-version` and `/sw.js` should be revalidated by the browser (`updateViaCache: 'none'` for
   the worker, `no-store` for the deployment fingerprint).

Never overwrite files while a deployment is half finished; finish the asset batch before the PHP/layout
batch. Because the version is based on the uploaded file's modification timestamp, make sure your upload
method writes a fresh modification time (normal FTP/File Manager uploads do; avoid tools that preserve
the old timestamps when content changes).

## Retaining previous release assets

- Keep the previous release archive on your computer or in a hosting backup folder outside the web root.
- Keep old asset files that were replaced by a **different filename** (renamed/removed modules or images)
  for at least one release cycle.
- Files replaced in place are safe to overwrite: returning visitors receive the new `?v=` URL from the new
  HTML/import map, while opened tabs keep their already-loaded module graph.
- Do not delete the old `itams-*` caches manually; the activated service worker removes obsolete ITAMS
  caches itself and keeps the current static/runtime caches for offline use.
- Check `/app-version`, log in with a test account, and hard-refresh once after uploading. A successful
  check should show the new build fingerprint and the import map should contain versioned module URLs.

## Post-deploy checks

- `GET /app-version` returns `{"version":"<build>"}` with `Cache-Control: no-store`.
- View page source: `<meta name="itams-build" content="...">` and `<script type="importmap">` appear in
  `<head>`, and `main.js` plus nested modules have `?v=<timestamp>`.
- Change one nested module (for example `modal.js`) on a test copy and confirm only that module's `?v=`
  changes while `main.js` stays the same.
- Open an installed PWA or a tab left open during deployment: an update prompt appears (or can be
  triggered by revisiting the tab) and does not interrupt dirty forms or active transactions.
