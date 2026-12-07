# @moix197/mailer

Email sending infrastructure for workspace invitations, notifications, and scheduled digest jobs.

## Overview

This package provides:
- **`sendCustomEmail`** — low-level email send via AWS SES / nodemailer
- **Email templates** — HTML builders for workspace invites, notifications, and digest emails
- **Scheduled job helpers** — business logic for global recurring email jobs (daily notification and tasks digests)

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

---

### HTML escaping

All HTML the package builds escapes dynamic values (`escapeHtml` / `escapeHtmlUrl` from `@moix197/helpers`):

- **Custom-template emails** (`sendEmails`, `sendEmailFromHook`, `sendEmail` hooks): the `body` is interpolated with `interpolateHtml`, so `{field}` values are HTML-escaped. Use `{html:field}` only for trusted rich text; it is run through `sanitizeRichTextHtml`. Subjects use plain `interpolateString` (no escaping: they are headers, not HTML).
- **`EmailBlocks`**: `heading`, `paragraph`, `infoBox`, `button`, `detailList` escape their text; `button` URLs must be `http(s)`/`mailto`/root-relative (else `#`). `EmailBlocks.html(html)` is the opt-in for trusted rich text (sanitized).
- **`buildBrandedEmail`**: `appName`/`footerText` are escaped; `brandColor` must be a 6-digit hex (else the default).
- Invite, verification and digest emails escape tenant/workspace names, notification/task titles and link values.

---

### Scheduled Jobs (`src/helpers/scheduledJobs.ts`)

#### `sendDailyNotificationDigest(deps, jobData?)`

Queries all unread notifications (system-wide), groups by recipient, and sends a daily digest email to each user. Each email is rendered in the tenant's configured language (see Digest Localization below).

```typescript
import { sendDailyNotificationDigest } from "@moix197/mailer/src/helpers/scheduledJobs";

const result = await sendDailyNotificationDigest({ getDataFromDb, models, systemTenantId });
// => { success: true, emailsSent: 42, emailsFailed: 0, duration: 1200, message: "..." }
```

#### `sendDailyTasksDigest(deps, jobData?)`

Queries all upcoming tasks (due within `daysAhead` days, default 7), groups by assignee, and sends a daily digest email to each user. Each email is rendered in the tenant's configured language.

```typescript
import { sendDailyTasksDigest } from "@moix197/mailer/src/helpers/scheduledJobs";

const result = await sendDailyTasksDigest({ getDataFromDb, models, systemTenantId }, { daysAhead: 3 });
```

#### `buildNotificationDigestContent(userName, count)` _(exported pure function)_

Returns a `{ en, es }` translatable content object for the notification digest email (subject, greeting, CTAs, footer). No DB or mailer calls. Used for unit testing and content reuse.

#### `buildTasksDigestContent(userName, count)` _(exported pure function)_

Returns a `{ en, es }` translatable content object for the tasks digest email. No DB or mailer calls.

---

### Digest Localization

Both daily digests (`sendDailyNotificationDigest` and `sendDailyTasksDigest`) resolve the recipient tenant's language from the **already-populated `tenantId` document** on each record. No additional DB fetch is made.

- Locale is resolved via `resolveTenantLanguage(tenant)` from `@moix197/i18n/server`.
- If `tenant.language` is missing or not a supported locale, the email falls back to English (`"en"`).
- Subject and body strings are resolved from `{ en, es }` content objects via `translateString(content, locale)` from `@moix197/i18n`.
- The `sendCustomEmail` call always receives a **plain string** subject — locale resolution happens before the mailer call.

> **Dependency note:** The `tenantId` populate in both digest queries uses `{ path: "tenantId" }` with no `select` projection, so `tenantId.language` is always present. If a future change adds a `select` projection, locale resolution will silently fall back to English.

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

Test files: `src/__tests__/scheduledJobs.i18n.test.ts` — covers locale resolution, Spanish/English subject rendering, singular/plural interpolation, and `sendCustomEmail` not-called guards. `src/__tests__/emailEscaping.test.ts` — HTML-injection regressions for custom bodies, `EmailBlocks`, `QuickEmails` and branding.
