# Web Push (pure vanilla PHP — no Composer, no third-party packages)

ITAMS Web Push uses only native PHP (OpenSSL, cURL, hash_hmac/hash_hkdf, PDO, JSON), native JavaScript
(Service Worker, Push API, Notifications API), MySQL, and the existing database job queue + CLI worker.

Standards implemented directly with OpenSSL primitives:
- **RFC 8292** — VAPID: ES256 JWT (`Authorization: vapid t=<JWT>, k=<public key>`), P-256 keys generated with `openssl_pkey_new`
- **RFC 8291** — Web Push message encryption: ephemeral P-256 ECDH, HKDF-SHA256 (`hash_hkdf`), auth secret binding
- **RFC 8188** — `aes128gcm` content coding: salt/record-size/key-id header, AES-128-GCM, `0x02` last-record delimiter
- **RFC 8030** — HTTP push delivery headers (`TTL`, `Urgency`) over HTTPS with native cURL

No custom cryptographic algorithms are invented. No Composer, no `vendor/`, no Node.js, no Firebase SDK.

## Technical limitations (read before deploying)

- **Only `aes128gcm` subscriptions are supported** (modern Chrome, Edge, Firefox, Safari 16.4+). Legacy `aesgcm`
  subscriptions are rejected at registration.
- **Windows/Laragon OpenSSL config:** PHP's `openssl_pkey_new` fails if `OPENSSL_CONF` is not loaded. `OpenSslConfig`
  automatically uses the bundled `extras/ssl/openssl.cnf` when present. Linux production normally needs nothing.
- **Acceptance ≠ display:** an HTTP 201/202 means the push service accepted the message; there is no delivery receipt
  without provider webhooks (not implemented). Status stays `accepted`.
- **iOS/iPadOS requires Home Screen installation** (standalone mode) for Web Push. The settings page shows instructions
  and does not show a broken toggle.
- **`pushsubscriptionchange`:** the Service Worker can only notify open pages; if no page is open, the subscription is
  re-synchronised the next time the user opens Settings > Notifications.
- **HTTPS:** Service Workers/Web Push require a secure context. `http://localhost` works for local development; phones
  and other machines need HTTPS (e.g. a secure tunnel) unless using localhost.
- **Notification UI + refresh:** the bell/dropdown and Notifications page now read the server `notifications` table
  (`/api/notifications`) and merge any remaining browser-demo notices (de-duplicated by type + text). Sync refreshes
  immediately on a Service Worker push message (`itams:push`), on focus/visibility/online, and with a light adaptive timer
  (20 s while the tab is visible, 60 s hidden, exponential backoff on errors) using the existing
  `/api/notifications/updates?cursor=` endpoint. No polling runs inside the Service Worker.
- **Background worker must be running** for push deliveries (and queued emails): `php bin/worker.php` (or a scheduled
  `--stop-when-empty` batch). Settings now shows the latest push delivery state and tells you when a test push is still
  queued because no worker is running.

## 1. Requirements

- PHP 8.3 CLI + web SAPI with extensions: `openssl`, `curl`, `hash`, `json`, `pdo_mysql`, `mbstring`
- MySQL 8.x (migrations 029–032)
- HTTPS in production (localhost is a secure context for development)

Verify:
```
php -m
```

## 2. Environment (.env)

```dotenv
APP_URL=http://localhost:8080
QUEUE_CONNECTION=database
QUEUE_NAME=notifications
QUEUE_MAX_ATTEMPTS=3
QUEUE_SLEEP_SECONDS=2
QUEUE_RETRY_AFTER=120

WEB_PUSH_ENABLED=true
VAPID_SUBJECT=mailto:you@example.com
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
WEB_PUSH_TTL=3600
WEB_PUSH_MAX_ATTEMPTS=3
WEB_PUSH_TIMEOUT=15
```

- `VAPID_SUBJECT` must be a `mailto:` address or an `https://` URL you control.
- Only `VAPID_PUBLIC_KEY` is sent to browsers; `VAPID_PRIVATE_KEY` never leaves the server (never logged, never in APIs).
- Rotating VAPID keys requires browsers to subscribe again. Generate once per environment.

## 3. Database migrations

```
php bin/migrate.php
```
Adds:
- `031_create_push_tables.sql` — `push_subscriptions`, `push_deliveries` (unique `(notification_id, subscription_id)`)
- `032_add_notification_push_preference.sql` — `notification_preferences.push_enabled` (default 1)

Rollback: `php bin/migrate.php rollback` (drops only those additions; existing tables/data untouched).

## 4. VAPID key generation (native OpenSSL)

```
php bin/generate-vapid-keys.php
```
- Writes `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` into `.env`; prints only the public key.
- Refuses to overwrite existing keys unless `--force` (rotation requires users to resubscribe).
- Generates P-256 via `openssl_pkey_new` (uses bundled `openssl.cnf` on Windows when needed).

## 5. Run locally (Windows / Laragon)

```
php -S 127.0.0.1:8080 -t public public/router.php
php bin/worker.php
```
Open `http://127.0.0.1:8080`, sign in, go to **Settings → Notifications → Push Notifications**:
1. Toggle **This device** on → browser asks for notification permission (only from this explicit click).
2. Click **Send test notification** → creates a real in-app notification and queues a push job (`Test notification queued.`).
3. The worker delivers it; the Service Worker shows the native notification; clicking it opens the relevant ITAMS page.

Worker options:
```
php bin/worker.php --once
php bin/worker.php --stop-when-empty --max-jobs=20   # Task Scheduler / cron batch mode
php bin/worker.php --max-runtime=3600
php bin/worker.php --prune-logs                       # remove old terminal deliveries/logs
```
The same worker processes both `email.send` and `push.send` jobs. If `WEB_PUSH_ENABLED=false` push jobs stay queued
without consuming attempts; if `MAIL_ENABLED=false` email jobs pause the same way.

## 6. Testing a real phone / other device

- Web Push requires HTTPS. Use a secure tunnel to your local server (e.g. Cloudflare Tunnel / ngrok / Laragon SSL),
  set `APP_URL` to the HTTPS URL, then visit from the device and allow notifications.
- iPhone/iPad: Share → **Add to Home Screen**, open the installed app, then enable push in Settings.
- Android Chrome/Edge/Firefox: works on the HTTPS origin directly.

## 7. Production deployment

- Serve the app over HTTPS.
- Set `WEB_PUSH_ENABLED=true`, production `VAPID_*`, `APP_URL=https://your-domain`.
- Run the worker continuously (`php bin/worker.php`) under a process supervisor, or schedule
  `php bin/worker.php --stop-when-empty --max-jobs=50` every minute (Task Scheduler/cron). Without a worker, deliveries stay queued.
- The worker is CLI-only; `bin/` is outside `public/` and `database/bootstrap.php` rejects non-CLI execution.

## 8. How the pieces work together

| Component | File(s) |
|---|---|
| Migrations | `database/migrations/029`, `030`, `031`, `032` |
| Web Push crypto (VAPID JWT + aes128gcm) | `app/Push/WebPushCrypto.php` |
| Native cURL transport + classification | `app/Push/WebPushTransport.php` |
| VAPID keys / settings | `app/Push/VapidKeys.php`, `app/Push/PushSettings.php` |
| Subscriptions & preferences service | `app/Services/Push/PushSubscriptionService.php` |
| Notification → push jobs | `app/Services/Push/PushNotificationService.php`, `app/Services/NotificationService.php` |
| Repositories | `app/Repositories/PushSubscriptionRepository.php`, `PushDeliveryRepository.php` |
| Queue job handler | `app/Jobs/SendPushNotificationJob.php` (`push.send`) |
| API | `app/Http/Controllers/PushSubscriptionController.php`, `routes/api.php` (`/api/push/public-key`, `/status`, `/subscribe`, `/unsubscribe`, `/test`) |
| Worker | `bin/worker.php`, `app/Queue/Worker.php` |
| Browser client | `public/sw.js`, `public/assets/js/services/pushService.js` |
| Settings UI | `public/assets/js/pages/shared/account/settings/notifications.js` |
| Tests | `tests/verify_push.php` (102 checks, offline) |
| Frontend server notification sync | `public/assets/js/services/serverNotifications.js`, `services/notificationService.js` |

Frontend: `serverNotifications.js` keeps the cached list + change cursor for `/api/notifications`; `notificationService.js`
merges server rows (`S:` ids) with browser-demo notices (`D:` ids) so the bell, dropdown, bulk selection, mark read/unread
and mark-all-read all operate on the real table while demo-only workflows keep working. Push arrival → Service Worker
message → `itams:push` → immediate refresh + shell repaint.

Flow: business service → `NotificationService::notify()` (same DB transaction) → notification row + `push_deliveries`
row per active device + `jobs` row (`push.send`, payload `{"delivery_id":N}`, dedupe key `push:delivery:N`) → commit →
worker claims job, re-checks ownership/account/preferences/TTL/subscription → native OpenSSL encryption + VAPID → cURL POST →
records `accepted`/`retrying`/`failed`/`uncertain`. Rolled-back business transactions leave no notification, delivery or job.

Classification: 2xx accepted; 400/401/403/404/410/413/422/3xx permanent (404/410 also disable the subscription; 401/403 do
not); 429 retryable honouring `Retry-After`; 5xx retryable with 30s/120s ±20% jitter; connect failures retryable; timeouts /
connection drops after sending / unknown responses are `uncertain` and never auto-resent. Stale reservations whose delivery
is `processing` become `uncertain` (no blind resend).

## 9. Security

- Subscriptions are owned by the session user; a shared browser endpoint can belong to only one account at a time
  (`endpoint_hash` unique). Worker re-checks ownership before every send — no cross-account leakage.
- Endpoints must be HTTPS and on known push services (FCM, Mozilla, Windows WNS, Apple); no private/localhost hosts,
  ports, credentials, or redirects. TLS verification is always on.
- Endpoint URLs, auth secrets and VAPID private key are never written to logs, API responses or job payloads.
- Permission is only requested from an explicit user click; nothing is auto-enabled on login.
- Subscriptions, push deliveries and preferences are per-session-user; `/api/push/*` requires auth + CSRF on writes,
  with per-session rate limits (subscribe/unsubscribe 20/min, test 5/min).
- Sign-out revokes this browser's server-side association (keep-alive request) and closes its native notifications;
  other devices are untouched. New accounts must explicitly opt in.

## 10. Settings UI

Settings → Notifications now includes a **Push Notifications** group:
- **Allow push notifications** — account-wide switch (`notification_preferences.push_enabled`); off = no pushes anywhere.
- **This device** — enable/disable this browser's subscription; shows states: unsupported browser, insecure connection,
  iOS install required, server disabled, permission denied, not enabled, subscribing, enabled, error.
- **Send test notification** — only shown when this device is active and allowed; queues a test push (never claims delivered)
  and refreshes to show the latest delivery outcome (`queued` → run the worker, `accepted`, `failed`, `uncertain`, ...).
- Existing category switches now save to the server's `notification_preferences.muted_types` (and stay mirrored to the
  demo store), which the worker checks before every push delivery.

## 11. Adding a new push-enabled event

Existing server-side event sources simply call `NotificationService::notify(NotificationEvent)` inside their transaction
(as `ReminderRunner` does). Push delivery is automatic for active subscriptions unless the recipient muted that type or
turned off the account switch. No extra push code is needed per event. Only add new notification types to
`NotificationCatalog::TYPES` / categories to `CATEGORIES` if the event truly needs a new category.

## 12. Troubleshooting

| Symptom | Check |
|---|---|
| Settings shows "disabled by the administrator" | `WEB_PUSH_ENABLED=true`, `VAPID_*` keys present/valid |
| Permission denied | Browser site settings → Notifications → Allow |
| `Send test notification` says queued but nothing arrives | Is `php bin/worker.php` running? Check `jobs`, `failed_jobs`, `push_deliveries`, `storage/logs/worker.log` |
| Delivery `failed` error `subscription_expired` | Device unsubscribed/expired; row disabled; user must re-enable on that device |
| Delivery `failed` `auth_failed` | VAPID keys / subject wrong for this environment; fix config (keys stay valid) |
| Delivery `uncertain` | Timeout/connection drop after sending — check provider/delivery; **do not blindly resend** |
| Key generation fails on Windows | Ensure `OPENSSL_CONF` resolves to PHP's bundled `extras/ssl/openssl.cnf` (handled automatically) |

Inspect:
```sql
SELECT id, employee_id, enabled, revoked_at, last_used_at, browser_name FROM push_subscriptions ORDER BY id;
SELECT id, notification_id, subscription_id, status, attempts, provider_status, error_code, accepted_at FROM push_deliveries ORDER BY id DESC LIMIT 50;
SELECT id, queue, job_type, status, attempts, available_at, reservation_token FROM jobs ORDER BY id;
SELECT id, job_type, attempts, error_code, failed_at FROM failed_jobs ORDER BY id DESC LIMIT 50;
```

## 13. Safe disable / rollback

- Disable without redeploying: set `WEB_PUSH_ENABLED=false` (API reports disabled, subscribe refused, worker pauses push
  jobs). Existing in-app notifications and email are unaffected; users keep their subscriptions in DB.
- Remove the feature completely: stop worker, revert modified files, then `php bin/migrate.php rollback` (if 031/032 were
  the last batch) to drop `push_subscriptions`, `push_deliveries` and `notification_preferences.push_enabled`.
- Delete browser subscriptions: Settings → Notifications → This device off, or in browser site settings.
