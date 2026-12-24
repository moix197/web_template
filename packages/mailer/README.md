# @moix197/mailer

Email sending infrastructure for workspace invitations, notifications, and scheduled digest jobs.

## Overview

This package provides:
- **`sendCustomEmail`** — low-level email send via nodemailer over AWS SES or SMTP (`SMTP_URL`)
- **Email templates** — HTML builders for workspace invites, notifications, and digest emails
- **Scheduled job helpers** — business logic for global recurring email jobs (daily summary of unread notifications, tasks digest)

---

## API / Available Methods & Components

### `sendCustomEmail(options)`

Sends a single transactional email.

```typescript
import { sendCustomEmail } from "@moix197/mailer";

await sendCustomEmail({
  to: "user@example.com",
  subject: "Your subject",
  html: "<p>Body</p>",
});
```

Optional: `headers` (extra message headers) and `sendOnce` (see `createTransport`).

---

### Transport configuration (`SMTP_URL` or AWS SES)

`setupMailer()` (`apps/base-app/src/config/setupMailer.ts`) only stores config (the transport values, the sender, `appName`, the brand name used by emails that are not given one, and `accentColor`, the `#rrggbb` colour of buttons and links in emails without a brand colour of their own; anything else keeps the default blue); it never validates or throws, so boot is unaffected. The transport is chosen at **send time** by `getMailer()` → `createTransport(getMailConfig())` (`src/transport.ts`):

| Config | Transport |
|---|---|
| `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY`, `AWS_SES_REGION` all set | AWS SES (unchanged behaviour; wins even when `SMTP_URL` is also set) |
| SES incomplete, `SMTP_URL` set | SMTP (partial SES values are ignored) |
| neither | every sender rejects with `Email is not configured: set SMTP_URL or the AWS_SES_* variables` |

`EMAIL_FROM` is required for either transport.

`SMTP_URL` format: `smtp://user:pass@host:587` (STARTTLS) or `smtps://user:pass@host:465` (implicit TLS). URL-encode special characters in the credentials (`@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23`). Default port is 587 for `smtp://`, 465 for `smtps://`.

TLS rule: for a non-local host, `smtp://` sets `requireTLS` (STARTTLS mandatory, no plaintext fallback). Local hosts (`localhost`, loopback, `::1`, RFC1918 addresses, single-label names such as the compose service `mailpit`) get no TLS requirement. Certificate checks are never disabled.

Serverless: a new transport is created per send and closed in a `finally` (no pooling, no module-level cache); timeouts are 10 s connect, 10 s greeting, 20 s socket. On Vercel use port 587 or 465: outbound port 25 is commonly blocked.

The URL and credentials are never logged; an invalid `SMTP_URL` throws the generic `SMTP_URL must be an smtp:// or smtps:// URL`.

| Export (`src/transport.ts`) | Purpose |
|---|---|
| `resolveTransportKind(config)` | Pure: `"ses"` or `"smtp"`, throws when neither is configured |
| `parseSmtpUrl(url)` | Pure: `SMTP_URL` → nodemailer SMTP options (port, `secure`, `requireTLS`, decoded `auth`, timeouts) |
| `createTransport(config, { sendOnce? })` | Builds a fresh SES or SMTP nodemailer transporter. `sendOnce` (also on `sendCustomEmail`) stops the AWS SDK from repeating a send whose answer got lost (three attempts by default) and limits the wait to 10 s for the connection and 20 s for the request; SMTP never repeats |

---

### HTML escaping

All HTML the package builds escapes dynamic values (`escapeHtml` / `escapeHtmlUrl` from `@moix197/helpers`):

- **Custom-template emails** (`sendEmails`, `sendEmailFromHook`, `sendEmail` hooks): the `body` is interpolated with `interpolateHtml`, so `{field}` values are HTML-escaped. Use `{html:field}` only for trusted rich text; it is run through `sanitizeRichTextHtml`. Subjects use plain `interpolateString` (no escaping: they are headers, not HTML).
- **`EmailBlocks`**: `heading`, `paragraph`, `infoBox`, `button`, `detailList` escape their text; `button` URLs must be `http(s)`/`mailto`/root-relative (else `#`). `EmailBlocks.html(html)` is the opt-in for trusted rich text (sanitized).
- **`buildBrandedEmail`**: `appName`/`footerText`/`lang`/`reasonText`/`reasonLinks` are escaped (`reasonText` replaces the English "why you get this" line, `reasonLinks` go under it); `brandColor` must be a 6-digit hex (else the default).
- Invite, verification and digest emails escape tenant/workspace names, notification/task titles and link values.

---

### Daily summary email (`src/helpers/notificationDigest/`)

#### `sendDailyNotificationDigest(deps, jobData?)`

One email per person and UTC day with their unread notifications. Safe to call as often as wanted, from several instances. Behaviour, limits and settings: root README "Built-in Jobs". The package decides when and how to send; the app provides the rest through `NotificationDigestDeps` (`createNotificationDigestDeps`, `apps/base-app/src/lib/notificationDigest.ts`):

| Field | Purpose |
|---|---|
| `isEnabled()` | The setting that switches it off, read at every run |
| `findSetupProblem()` | Why nothing can be sent (email or public address missing); checked before anyone is claimed |
| `store` | `createNotificationDigestStore` (`@moix197/db/server`): claims and progress |
| `listUserIds(after, limit)` | People in id order |
| `loadDigests({ since, cutoff, minNotifications })` | The summaries of those who have something to read and may receive it. Called for each batch, and again for each group of ten right before it is sent |
| `maxRunMs?` | Stop starting sends after this long; the next run goes on (serverless) |

`initializeScheduledJobWorkers` takes them as `notificationDigest`. The job throws when the mail server can't be used, so the queue retries it; single refused summaries are retried by a later run.

`verifyMailer()` checks that without sending anything: settings, and for SMTP the connection, certificate and login.

`FIRST_DIGEST_WINDOW_MS` (24 h) and `MAX_DIGEST_WINDOW_MS` (7 days) limit how far back a summary looks. `buildNotificationDigestEmail(digest)` returns `{ subject, html, headers }`: the footer links to `digest.unsubscribe.page` and `digest.settingsUrl`, and the headers offer one-click unsubscribe at `digest.unsubscribe.oneClick`; its texts are `uiStrings.dailySummary` (`@moix197/i18n`).

A failed send is `rejected` (tried again ten minutes later or more, five times at most), `unreachable` (the run stops, tried again) or `unknown` (may have gone out: never repeated; the run stops when a whole group ends like this); see `sendErrors.ts`.

---

### Scheduled Jobs (`src/helpers/scheduledJobs.ts`)

#### `sendDailyTasksDigest(deps, jobData?)`

Queries all upcoming tasks (due within `daysAhead` days, default 7), groups by assignee, and sends a daily digest email to each user. An app whose models have no `tasks` category sends nothing. Each email is rendered in the tenant's configured language.

**Not ready to schedule:** nothing stops the same email from going out twice, or to someone who is banned or left the workspace, and all tasks are loaded at once.

```typescript
import { sendDailyTasksDigest } from "@moix197/mailer/src/helpers/scheduledJobs";

const result = await sendDailyTasksDigest({ getDataFromDb, models, systemTenantId }, { daysAhead: 3 });
```

#### `buildTasksDigestContent(userName, count)` _(exported pure function)_

Returns a `{ en, es }` translatable content object for the tasks digest email. No DB or mailer calls.

---

### Tasks Digest Localization

`sendDailyTasksDigest` resolves the recipient tenant's language from the **already-populated `tenantId` document** on each record. No additional DB fetch is made.

- Locale is resolved via `resolveTenantLanguage(tenant)` from `@moix197/i18n/server`.
- If `tenant.language` is missing or not a supported locale, the email falls back to English (`"en"`).
- Subject and body strings are resolved from `{ en, es }` content objects via `translateString(content, locale)` from `@moix197/i18n`.
- The `sendCustomEmail` call always receives a **plain string** subject — locale resolution happens before the mailer call.

> **Dependency note:** The `tenantId` populate in its query uses `{ path: "tenantId" }` with no `select` projection, so `tenantId.language` is always present. If a future change adds a `select` projection, locale resolution will silently fall back to English.

Supported locales: `en`, `es`.

---

## Dependencies

| Package | Purpose |
|---|---|
| `@moix197/i18n` | `translateString` — resolves `{ en, es }` objects to plain strings |
| `@moix197/i18n/server` | `resolveTenantLanguage` — pure tenant language resolver (safe in BullMQ/cron context) |
| `@moix197/helpers` | `processInBatchesWithProgress` — batch email sending |
| `@moix197/observability/server` | Structured logging |

---

## Testing

Tests live in `src/__tests__/`. Run with:

```bash
npx turbo run test --filter=@moix197/mailer
# or directly:
cd packages/mailer && npx vitest run
```

Test files: `src/__tests__/notificationDigest.test.ts` — the daily summary's email, send errors and run rules (with a real database: `apps/base-app/src/__tests__/integration/notificationDigest.test.ts`). `src/__tests__/scheduledJobs.i18n.test.ts` — the tasks digest: covers locale resolution, Spanish/English subject rendering, singular/plural interpolation, and `sendCustomEmail` not-called guards. `src/__tests__/emailEscaping.test.ts` — HTML-injection regressions for custom bodies, `EmailBlocks`, `QuickEmails` and branding.
