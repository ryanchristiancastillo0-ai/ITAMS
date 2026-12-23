# Transactional email (Brevo) and the database job queue

Vanilla PHP + native cURL + MySQL/PDO + CLI worker. No Composer, no SDK, no external queue service.

## What is wired

| Piece | File |
|---|---|
| Migrations (`jobs`, `failed_jobs`, `email_logs`) | `database/migrations/029_create_jobs_tables.sql`, `030_create_email_logs_table.sql` |
| Configuration defaults | `config/mail.php`, `config/queue.php` |
| Settings objects (read from `.env`) | `app/Mail/MailSettings.php`, `app/Queue/QueueSettings.php` |
| Brevo REST client (cURL) | `app/Mail/BrevoMailer.php` + `app/Contracts/MailTransportInterface.php` |
| Templates + allowlist renderer | `app/Mail/EmailTemplateService.php`, `app/Views/emails/layout.php`, `app/Views/emails/test.php` |
| Email queue entry point | `app/Services/Mail/EmailService.php` |
| Repositories / queue | `app/Repositories/EmailLogRepository.php`, `app/Queue/DatabaseQueue.php` |
| Job handler + worker | `app/Jobs/SendEmailJob.php`, `app/Queue/Worker.php` |
| CLI | `bin/worker.php`, `bin/test-email.php` |
| Tests | `tests/verify_mail.php` |

No existing page or business workflow calls `EmailService` yet. The existing "Send a reminder" button on Assignment details is still
the browser demo store (localStorage), and the forgot-password screen is still a placeholder. Wiring either one is a separate,
explicit decision (see "Adding a workflow" below).

## Environment (`.env`)

```dotenv
APP_URL=http://localhost:8080

MAIL_DRIVER=brevo
MAIL_ENABLED=false          # set true after adding BREVO_API_KEY and MAIL_FROM_ADDRESS
MAIL_MODE=sandbox           # sandbox | development | production
BREVO_API_KEY=              # put your Brevo API key here (server-side only, never commit)
MAIL_FROM_ADDRESS=          # verified sender address in Brevo
MAIL_FROM_NAME="ITAMS"
MAIL_TEST_RECIPIENT=        # required for development mode (and handy for sandbox tests)
MAIL_CONNECT_TIMEOUT=5
MAIL_REQUEST_TIMEOUT=15
MAIL_LOG_RETENTION_DAYS=90

QUEUE_CONNECTION=database
QUEUE_NAME=notifications
QUEUE_MAX_ATTEMPTS=3
QUEUE_SLEEP_SECONDS=2
QUEUE_RETRY_AFTER=120

WORKER_MAX_JOBS=100
WORKER_MAX_RUNTIME=3600
```

Modes:

- **sandbox** (safe default): payload includes `"headers": {"X-Sib-Sandbox": "drop"}`; Brevo validates the call without delivering.
  The email log ends as `status = sandbox`.
- **development**: every To/CC/BCC is replaced with `MAIL_TEST_RECIPIENT`; the subject gets the `[DEV]` prefix; original recipient
  addresses never appear in the payload. Fails safely when `MAIL_TEST_RECIPIENT` is missing.
- **production**: sends to the authorised recipient; requires a valid API key, verified sender address, and a public `https` `APP_URL`
  (localhost is rejected).
- Jobs store their `delivery_mode` at queue time. The worker refuses to process a job if the current `MAIL_MODE` differs
  (`mode_mismatch`), so sandbox/development jobs can never become live emails after an environment change.

## Run locally (Windows / Laragon)

PHP used below: `C:\laragon\bin\php\php-8.3.33-Win32-vs16-x64\php.exe`.

1. Run the two new migrations (you said you will run them yourself):
   ```
   php bin/migrate.php status
   php bin/migrate.php
   ```
   Rollback of the last batch (`php bin/migrate.php rollback`) drops only the three new tables.

2. Configure Brevo in `.env`:
   - `BREVO_API_KEY` – create in Brevo → SMTP & API → API keys.
   - `MAIL_FROM_ADDRESS` – an address verified as a sender in Brevo.
   - `MAIL_MODE=sandbox`, `MAIL_ENABLED=true` (set `MAIL_TEST_RECIPIENT` too if you want development-mode tests later).

3. Verify the API wiring without touching the queue (CLI diagnostic, same cURL client + templates as the worker):
   ```
   php bin/test-email.php --to=you@example.com
   ```
   In sandbox mode Brevo validates the request and drops the message. The command prints the sanitised result
   (`Accepted by Brevo ... [sandbox: not delivered]` or an error code). It never needs `MAIL_ENABLED=true`.

4. Web server (note: `public/router.php` serves static assets; `public/index.php` alone returns 404 for assets):
   ```
   php -S 127.0.0.1:8080 -t public public/router.php
   ```

5. Worker (second terminal) — handles both email (`email.send`) and Web Push (`push.send`) jobs on the shared `notifications` queue:
   ```
   php bin/worker.php
   ```
   Useful options:
   ```
   php bin/worker.php --once
   php bin/worker.php --stop-when-empty --max-jobs=20     # one-shot batch (Task Scheduler / cron)
   php bin/worker.php --max-runtime=3600
   php bin/worker.php --prune-logs                        # delete old finished email logs/push deliveries
   ```
   The worker refuses to run over HTTP (shared CLI guard in `database/bootstrap.php`). While `MAIL_ENABLED=false` email
   jobs are paused (released without consuming attempts) and push jobs still run; while `WEB_PUSH_ENABLED=false` push jobs
   are paused the same way. Logs go to `stderr` and `storage/logs/worker.log`.
   Restart the worker after code changes. On Windows without a persistent process, run the one-shot batch from Task Scheduler
   (e.g. every minute) or manually. Without either, emails stay `queued` — that is a deployment limitation, not a silent drop.

## Adding a workflow (reusable API)

Call `EmailService::queue()` **inside the existing business transaction** (`TransactionManagerInterface::run()`), after the
business change and audit/notification writes. The log row and queue job commit or roll back with the business change.

```php
$out = $emailService->queue([
    'email_type' => 'assignment-reminder',             // business event name
    'template' => 'assignment-reminder',               // must be in EmailTemplateService::TEMPLATES allowlist
    'recipient_email' => $employee['email'],           // resolved from authorised DB records
    'recipient_name' => $employee['name'],
    'employee_id' => $employee['id'],                  // optional FK to employees for traceability
    'subject' => 'Reminder: please acknowledge your equipment',
    'template_data' => ['asset_tag' => 'AST-000001'],  // immutable snapshot, escaped when rendered
    'idempotency_key' => 'assignment-reminder:' . $assignmentId . ':' . $employee['id'],
]);
// ['status' => 'queued', 'email_log_id' => 12, 'duplicate' => false]
```

- Never call Brevo from a controller or service. Only the worker sends.
- Same `idempotency_key` again returns the existing row (`duplicate => true`) and creates no second job.
- A new template = add the PHP view under `app/Views/emails/` and one line to `EmailTemplateService::TEMPLATES`.
- `EmailService` only queues when `MAIL_ENABLED=true` and configuration is valid; it throws
  `MailConfigurationException` or `ValidationException` with safe messages (no credentials).

## Status model (`email_logs.status`)

`queued` → `processing` (written before the provider call) → `accepted` (Brevo HTTP 201; not proof of inbox delivery) or
`sandbox` (same, sandbox mode). Retryable failures → `retrying`; permanent failures → `failed` with `failed_at`, `error_code`,
`error_message`. Ambiguous outcomes (timeout after send, interrupted connection, 2xx without `messageId`, worker crash while
`processing`) → `uncertain`: **never auto-resent**; reconcile manually in Brevo. `delivered`/`bounced` are not used until provider
webhooks exist.

## Retries, failure handling, recovery

- Max 3 attempts (`QUEUE_MAX_ATTEMPTS`). Retryable: backoff 30 s then 120 s with ±20% jitter; provider `Retry-After` is honoured
  (capped at 15 minutes).
- Permanent: invalid payload/recipient/subject, missing/invalid config, HTTP 400/401/403/404/422, mode mismatch, unknown job type,
  unknown template.
- Retryable: connection failure before sending, HTTP 429, 5xx.
- Stale reservations (`QUEUE_RETRY_AFTER` seconds): if the email log is still `queued`/`retrying` the job is released for another
  attempt; if it is `processing` the email is marked `uncertain` and moved to `failed_jobs` (`delivery_uncertain`) instead of resending.
- Claiming is atomic (`SELECT ... FOR UPDATE SKIP LOCKED` on MySQL, conditional `UPDATE` fallback for SQLite tests); every
  settlement write checks the worker's `reservation_token`.
- Unexpected handler exceptions are retried with bounded attempts, then failed with `unexpected_error`.

## Inspecting / operating

```sql
SELECT id, queue, job_type, status, attempts, available_at, reserved_at, reserved_by
FROM jobs ORDER BY id;

SELECT id, original_job_id, queue, job_type, attempts, error_code, failed_at
FROM failed_jobs ORDER BY id DESC LIMIT 50;

SELECT id, email_type, recipient_email, delivery_mode, status, provider_message_id,
       attempts, queued_at, accepted_at, failed_at, error_code, error_message
FROM email_logs ORDER BY id DESC LIMIT 50;
```

Retrying a failed job is intentionally manual: inspect `failed_jobs`, fix the cause (config, recipient, mode), then re-queue through
the owning workflow with a new idempotency key if appropriate. Do not blindly resend `error_code = delivery_uncertain`.

## Tests

```
php tests/verify_mail.php          # mail integration, queue, worker, retries, stale recovery, security (no network)
php tests/verify_backend.php       # existing backend checks (SQLite fixture now includes the new tables)
php database/tests/verify.php      # every migration parses, has Up+Down, rollback works
```

`tests/verify_mail.php` uses a fake `MailTransportInterface` and an injectable HTTP seam in `BrevoMailer`, so no real email is
ever sent and no Brevo credentials are needed.

## Security notes

- API key lives only in `.env` (outside `public/`, git-ignored) and is sent only in the server-side cURL header. It never reaches
  browser JavaScript, the database, job payloads, email_logs, error messages or logs.
- Endpoint is fixed (`https://api.brevo.com/v3/smtp/email`); TLS verification is always on; redirects are not followed.
- Job payloads contain only `{"email_log_id": N}` and are validated; the handler allowlist is explicit (`email.send`).
- Templates are an allowlist; dynamic values are escaped with `e()`; subjects and names reject CR/LF (header injection).
- Workers are CLI-only and never started from HTTP requests.

## Email templates and password reset

Email HTML lives in `app/Views/emails/` and is rendered by `EmailTemplateService` through an allowlist (`TEMPLATES`):

- `layout.php` — shared 600px responsive card matching the ITAMS UI (DM Sans/system font stack, white card on `#f6f8fa`,
  `#2563d9` blue button, CSS-only brand tile that never breaks when remote images are blocked, preheader, footer).
  `@media (prefers-color-scheme: dark)` swaps the ITAMS dark-theme tokens (card `#171d26`, text `#a5b1c2`, button `#60a5fa`).
- `partials/button.php` — reusable bulletproof primary button (`$url`, `$label`).
- `partials/note.php` — reusable info callout (`$noteTitle`, `$noteText`).
- `forgot-password.php` — password reset email: greeting, explanation, **Reset password** button, expiry note,
  copy/paste fallback link and "Didn't request this?" security notice.
- `test.php` — Brevo diagnostic email using the same layout.

Adding a template: create the PHP view, add one line to `EmailTemplateService::TEMPLATES`, then queue it with
`EmailService::queue(['template' => '...'])` or render it directly.

Preview the reset email UI via Brevo (sandbox validates and drops; development delivers to `MAIL_TEST_RECIPIENT`):
```
php bin/test-email.php --to=you@example.com --template=forgot-password
```

### Forgot password flow

- `GET/POST /forgot-password` creates a single-use 64-hex token (60 minute expiry, hashed with SHA-256 in
  `password_resets`; only the hash is stored) and sends the `forgot-password` email **synchronously** through the Brevo
  transport, so the one-time token is never stored in `jobs` or `email_logs`. `email_logs` records a safe row with
  `template_data = NULL` (no token). `GET/POST /reset-password?token=…` consumes the token atomically with the password
  update and writes an audit entry.
- The response is always the same for valid, unknown, passwordless or inactive accounts (no account enumeration), and
  requests are rate limited (3 per 15 minutes per email/IP). A failed provider delivery invalidates the token.
  In `MAIL_MODE=sandbox` the Brevo call is validated but dropped (no inbox delivery); set `MAIL_MODE=development` with
  `MAIL_TEST_RECIPIENT` (or `production`) to receive real reset links.

## Limitations

- No provider webhooks: final state is `accepted`/`sandbox`, never `delivered`/`bounced`.
- No CC/BCC/attachments (no existing workflow uses them).
- No UI workflow or HTTP endpoint is wired yet; the queue/worker/CLI are ready for approved business events.
- Persistent worker is not assumed; use Task Scheduler/cron one-shot batches in production if no daemon is available.
