# `@moix197/email-integrations`

Inbound email reception for the platform. Connects tenant Gmail accounts via OAuth2 + Google Pub/Sub push notifications, and stores normalized messages in the `incomingEmails` collection. Supports multiple email accounts per tenant — each account creates its own integration, and incoming emails are tagged with `integrationEmail` for filtering by source account in the dashboard. Designed with a clear provider abstraction so additional email providers (e.g. Outlook) can be added without touching the worker or webhook infrastructure.

> **Server-only package.** Import exclusively from `@moix197/email-integrations/server`. Never import in client components or any file that runs in the browser.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Data Flow](#data-flow)
3. [Package Structure](#package-structure)
4. [Configuration & Environment Variables](#configuration--environment-variables)
5. [One-Time GCP Setup](#one-time-gcp-setup)
6. [How It Works](#how-it-works)
   - [OAuth Connect Flow](#oauth-connect-flow)
   - [Ingest Pipeline](#ingest-pipeline)
   - [Token Refresh](#token-refresh)
   - [Watch Lifecycle & Renewal](#watch-lifecycle--renewal)
   - [historyId Invalidation Recovery](#historyid-invalidation-recovery)
   - [Idempotency](#idempotency)
7. [Data Models](#data-models)
8. [Status Types](#status-types)
9. [API Routes](#api-routes)
10. [Worker & Scheduled Jobs](#worker--scheduled-jobs)
11. [Testing](#testing)
12. [Adding a New Email Provider](#adding-a-new-email-provider)

---

## Architecture Overview

```
packages/email-integrations/          ← all provider logic lives here
apps/base-app/src/
  data/models/EmailIntegration.model.ts
  data/models/IncomingEmail.model.ts
  data/config/emailIntegrations.ts    ← dashboard category
  data/config/incomingEmails.ts       ← dashboard category
  config/setupEmailIntegrations.ts    ← env → config singleton
  app/api/email/                      ← OAuth routes (thin)
  app/api/webhooks/gmail/push/        ← Pub/Sub webhook (thin)
```

The package is structured like `packages/payments`: one package owns all external provider logic (OAuth, inbox watching, message ingestion). App routes are thin — they call into the package and let it do the work.

**Config singleton:** `setEmailIntegrationsConfig()` is called once at startup (`setupEmailIntegrations()` in `apps/base-app/src/config/`). All provider functions read from the singleton via `getEmailIntegrationsConfig()` — no env vars are accessed directly inside the package.

---

## Data Flow

```
1. Tenant connects Gmail account (multiple accounts supported per tenant)
   GET /api/email/connect/gmail
        ↓ generates OAuth URL + state JWT
   Browser → Google OAuth consent
        ↓ authorization code
   GET /api/email/callback/gmail
        ↓ exchanges code → tokens → registerWatch()
   emailIntegrations doc { status: "connected" }

2. New email arrives in Gmail
   Gmail → Pub/Sub topic → push to /api/webhooks/gmail/push
        ↓ OIDC verified, integration resolved by email address
   BullMQ job enqueued (EMAIL_INGEST, 2s delay, deduplicated by jobId)
        ↓ emailIngestWorker picks up job
   refreshToken if needed
   fetchHistorySince(startHistoryId) with pagination
   gmail.users.messages.get() for each INBOX message
   normalizeMessage()
   isAutomatedEmail() check — List-*/noreply signals → skip, never stored
   addItemToDb("incomingEmails")
   advance historyId in emailIntegrations doc

3. Watch renewal (every 24h scheduled job)
   renewExpiringWatches() finds integrations with watchExpiry < now+24h
        ↓ calls renewWatch() for each connected one
   watchExpiry updated to +7 days
```

---

## Package Structure

```
packages/email-integrations/
├── package.json
├── server.ts                          ← single public export (server-only)
├── index.ts                           ← re-exports server.ts
└── src/
    ├── config.ts                      ← EmailIntegrationsConfig singleton + types
    ├── queueAdapter.ts                ← enqueueEmailIngest() – lazy queue import
    ├── renewExpiringWatches.ts        ← scheduled watch renewal logic
    ├── helpers/
    │   ├── token.ts                   ← needsRefresh(), isPermanentOAuthError()
    │   ├── emailAddress.ts            ← parseEmailAddress(), isSingleEmailAddress()
    │   ├── pubsub.ts                  ← decodePubSubPayload()
    │   ├── isAutomatedEmail.ts        ← isAutomatedEmail() — Layer 1 pre-filter
    │   └── index.ts                   ← barrel re-export
    ├── providers/
    │   └── gmail/
    │       ├── client.ts              ← buildGmailOAuth2Client() from config singleton
    │       ├── gmailApi.ts            ← the Gmail API client only; import `gmail` from here, never from the
    │       │                             `googleapis` root (it loads every Google API: ~100 MB, ~0.7 s)
    │       ├── oauth.ts               ← generateAuthUrl(), exchangeCodeForTokens(),
    │       │                             refreshAccessToken(), revokeToken(),
    │       │                             getConnectedEmail()
    │       ├── watchManager.ts        ← registerWatch(), renewWatch()
    │       ├── historyFetcher.ts      ← fetchHistorySince() with pagination + 404 recovery
    │       ├── messageNormalizer.ts   ← normalizeMessage() pure fn → NormalizedEmail
    │       └── notifyDisconnected.ts  ← email to tenant owner on token revocation
    └── workers/
        └── emailIngestWorker.ts      ← BullMQ worker: EMAIL_INGEST + gmail-watch-renewal
```

### Key interfaces exported from `server.ts`

| Interface / Type | Description |
|---|---|
| `OAuthTokens` | `{ accessToken, refreshToken, tokenExpiry }` |
| `TokenRefreshResult` | Discriminated union: `{ ok: true; tokens }` \| `{ ok: false; permanent; error }` |
| `EmailIntegrationsConfig` | Full config shape passed to `setEmailIntegrationsConfig()` |
| `NormalizedEmail` | Shape stored in `incomingEmails` collection |
| `WatchResult` | `{ historyId, watchExpiry }` returned by `registerWatch()` / `renewWatch()` |
| `FetchHistoryResult` | `{ messageIds, watchUpdate? }` returned by `fetchHistorySince()` |
| `EmailIngestWorkerConfig` | DI config required by `initializeEmailIngestWorker()` (typed DB/mailer functions, `models: ModelRegistry`, opaque `afterNewHooks`; their hook reads go through `buildTenantPinnedRead` pinned to the integration's tenant) |
| `EmailIntegration` / `IncomingEmail` / `DocumentId` | Stored document shapes of `emailIntegrations` / `incomingEmails` (also exported, types only, from `@moix197/email-integrations`) |
| `GetDataFromDbFn` / `UpdateItemFromDbFn` / `AddItemToDbFn` / `SendEmailsFn` / `ModelRegistry` | Injected dependency signatures (implemented by `@moix197/db` / `@moix197/mailer`) |
| `EmailIngestJobData` / `GmailWatchRenewalJobData` / `EmailIngestQueueJobData` | `email_ingest` queue payloads |
| `getErrorField()` / `isDuplicateKeyError()` | Pure guards for reading caught errors (also exported from `@moix197/email-integrations`) |

---

## Configuration & Environment Variables

Call `setupEmailIntegrations()` once at app startup (already done in `apps/base-app/src/config/setupEmailIntegrations.ts`). It reads the following env vars and calls `setEmailIntegrationsConfig()`:

```env
# Gmail OAuth credentials
# Falls back to GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET if GMAIL_* not set
# (same GCP OAuth app works for both NextAuth and Gmail)
GMAIL_CLIENT_ID=
GMAIL_CLIENT_SECRET=
GMAIL_REDIRECT_URI=https://your-domain.com/api/email/callback/gmail

# Google Pub/Sub
GMAIL_PUBSUB_TOPIC=projects/YOUR_GCP_PROJECT/topics/gmail-push
GMAIL_PUBSUB_AUDIENCE=https://your-domain.com/api/webhooks/gmail/push
# Service account the push subscription authenticates as (OIDC `email` claim).
# Required: when this or the audience is empty every push is rejected.
GMAIL_PUBSUB_SERVICE_ACCOUNT=gmail-push@YOUR_GCP_PROJECT.iam.gserviceaccount.com

# State JWT for OAuth callback (prevents CSRF)
EMAIL_INTEGRATION_STATE_SECRET=<random 32+ byte secret>

# Encryption for OAuth tokens at rest
# Do NOT reuse payment encryption keys
EMAIL_ENCRYPTION_KEY=<32-byte hex>
EMAIL_ENCRYPTION_SALT=<16-byte hex>
```

**Token encryption** is handled by `encryptCredentials` / `decryptCredentials` from `@moix197/helpers`, applied via Mongoose middleware in `EmailIntegration.model.ts`. The middleware handles both plain object assignment (`credentials: {...}`) and dot-notation updates (`credentials.accessToken`, etc.) that Mongoose emits after `flattenUpdateObject()`.

---

## One-Time GCP Setup

These steps are done once in the Google Cloud Console — they are not code changes:

1. Create a GCP project (or reuse the one for Google OAuth login).
2. Enable the **Gmail API** and **Cloud Pub/Sub API**.
3. Create a Pub/Sub topic named `gmail-push`.
4. Create a **push subscription** on that topic targeting `GMAIL_PUBSUB_AUDIENCE` (your webhook URL), with **authentication enabled**: pick a service account (set it as `GMAIL_PUBSUB_SERVICE_ACCOUNT`) and set the audience to `GMAIL_PUBSUB_AUDIENCE`.
5. Grant the service account `gmail-api-push@system.gserviceaccount.com` the **Pub/Sub Publisher** role on the topic. This allows Gmail to push to your subscription.

---

## How It Works

### OAuth Connect Flow

```
GET /api/email/connect/gmail
```

1. Authenticates the user via `requireUserWithRole`.
2. Signs a state JWT (`{ tenantId, userTenantId, nonce }`, 10 min) with `EMAIL_INTEGRATION_STATE_SECRET`. The nonce is generated with `generateInviteToken()` and also set in the `gmail_oauth_nonce` cookie (httpOnly, Secure outside development, SameSite=Lax, path `/api/email/callback/gmail`, 10 min).
3. Returns the Google OAuth URL (offline access, `prompt: "consent"` to always get a refresh token).

Multiple Gmail accounts can be connected per tenant. The unique index `{ tenantId, provider, email }` prevents duplicate integrations for the same email address while allowing different addresses.

```
GET /api/email/callback/gmail?code=...&state=...
```

1. Verifies the state with `verifyGmailOAuthState()` (`apps/base-app/src/lib/gmailOAuthState.ts`); any failure redirects to `/dashboard?emailConnect=error`:
   - JWT signature and expiry;
   - state nonce equals the `gmail_oauth_nonce` cookie (constant-time), so a state can't be replayed from another browser (login CSRF / account-linking attack);
   - the logged-in session user owns the state's `userTenantId` in its `tenantId` (`requireUserWithRole` membership lookup with `emailIntegrations:create`).
   The nonce cookie is cleared on every outcome.
2. Calls `exchangeCodeForTokens(code)` → `OAuthTokens`.
3. Calls `getConnectedEmail(accessToken)` to fetch the Gmail address.
4. **Upsert logic**: looks for an existing `{ tenantId, provider: "gmail", email }` document.
   - If found: updates credentials, sets `status: "connected"`, clears `disconnectReason`, resets `syncStatus: "ok"`, calls `registerWatch()`.
   - If not found: creates a new document, then calls `registerWatch()`.
5. Stores the `historyId` returned by `registerWatch()` as the baseline for future history fetches.
6. Broadcasts `category:itemCreated` or `category:itemUpdated` via `secureBroadcast`, so the original tab auto-updates in real time.

### Disconnect (Config-Driven)

Disconnect is **not** a custom API route. It uses the platform's config-driven system via the generic `POST /api/update` endpoint:

1. The `emailIntegrations` config declares a `customAction` with `actionType: "updateField"` that sets `status: "disconnected"`.
2. A `beforeUpdate` lifecycle hook (`addValue`) automatically sets `disconnectReason: "manual"` when status changes to `"disconnected"`.
3. The generic update route handles auth, tenant scoping, validation, DB update, and real-time broadcast.

This follows the same pattern as `aiEmailDrafts` (approve/reject/send actions).

### Reconnect (Config-Driven)

Reconnect uses the `backendAction` custom action type (see [Config-Driven Actions](#config-driven-actions--backendaction)). It calls the same `/api/email/connect/gmail` endpoint and opens the OAuth URL in a new tab. The callback's upsert logic handles reconnecting an existing disconnected integration.

---

### Ingest Pipeline

```
POST /api/webhooks/gmail/push
```

The webhook route delegates to a pure `handleGmailPush(rawBody, authHeader, deps)` function (testable without HTTP).

1. **OIDC verification**: verifies the Bearer token via Google's JWKS using `google-auth-library` (v11). The `aud` claim must match `GMAIL_PUBSUB_AUDIENCE`, the `email` claim must equal `GMAIL_PUBSUB_SERVICE_ACCOUNT` and `email_verified` must be `true` (any Google-signed token for another account is rejected). Fails closed when either env var is empty. Non-2xx is never returned — all errors log silently and return `200` to prevent Pub/Sub retry storms.
2. **Payload decode**: `decodePubSubPayload()` base64-decodes the Pub/Sub message and extracts `emailAddress` + `historyId`.
3. **Tenant resolution**: queries `emailIntegrations` by `{ email: emailAddress, status: "connected" }`. If no match, logs a warning and returns `200` without enqueuing. The same mailbox may be connected by several tenants: every matching integration gets its own job (a failed enqueue for one does not skip the others).
4. **Enqueue**: calls `enqueueEmailIngest(integrationId, historyId, tenantId)` per integration (the worker pins its integration lookup to `tenantId`) with:
   - `jobId: "email_ingest_${integrationId}"` — deduplicates pushes for the same integration within the 2-second delay window.
   - `delay: 2000ms` — allows Gmail to finish delivering the message before fetching history.

**Worker (`emailIngestWorker.ts`)**

Registered on `EMAIL_INGEST_QUEUE` (local constant from `src/constants.ts`). Handles two job types dispatched by `job.data.type`:

| Job type | Triggered by | Handler |
|---|---|---|
| `EMAIL_INGEST` | Pub/Sub webhook | `processEmailIngest()` |
| `gmail-watch-renewal` | Scheduled job (daily) | `renewExpiringWatches()`; with `isTenantFeatureEnabled`, its integration read drops integrations of tenants without `gmail`, so their watch lapses |

`processEmailIngest()` steps:

1. Load integration from DB; abort if not found or not `"connected"`. **Feature gate:** when the optional `isTenantFeatureEnabled(tenantId)` (`EmailIngestWorkerConfig`, type `TenantFeatureCheck`; the app passes its per-industry `gmail` check) returns false, the job returns here: no watch renewal, history fetch or insert, no error and no retry. Gmail pushes for such tenants (`webhooks/gmail/push` is not route-gated per tenant) end here. A rejecting check (DB error) fails the job so the queue retries. Absent: every tenant has `gmail`.
2. **Inline watch renewal**: if `watchExpiry < now`, renew before fetching history.
3. **Token refresh**: if `needsRefresh(tokenExpiry)`, call `refreshAccessToken()`. See [Token Refresh](#token-refresh).
4. **Fetch history**: `fetchHistorySince(credentials, startHistoryId)`. See [historyId Invalidation Recovery](#historyid-invalidation-recovery).
5. **Per-message loop**: for each `messageId`, fetch full message from `gmail.users.messages.get()`, normalize with `normalizeMessage()`, run `isAutomatedEmail()` pre-filter, insert into `incomingEmails` with `integrationEmail` snapshotted from the integration's `email` field. Duplicate key errors (code 11000) are silently skipped.
6. **Advance `historyId`**: update `emailIntegrations` with `{ historyId: pushHistoryId, syncStatus: "ok" }`.

#### Ingestion Pre-Filter (Layer 1)

Before storing a normalized message, `isAutomatedEmail()` checks for signals that indicate the email is automated (newsletters, transactional notifications, bounce messages). Detected emails are discarded — no DB record is created and no AI processing runs.

**Checks (evaluated in order, first match wins):**

1. `rawMetadata.listUnsubscribe` header present → reason: `"listUnsubscribe"`
2. `rawMetadata.listId` header present → reason: `"listId"`
3. Sender matches automated pattern → reason: `"automatedSender"`
   - Pattern: `/^no-?reply@|^notifications?@|^mailer@|^do-not-reply@|^bounce@/i`

**Structured logging** includes `messageId`, `from`, and `reason` for diagnosability.

**Idempotency**: re-delivered Gmail messages hit the same header check and are skipped again. No DB state is needed for the pre-filter.

**File**: `src/helpers/isAutomatedEmail.ts`

---

### Token Refresh

`needsRefresh(tokenExpiry)` returns `true` if the token expires within 5 minutes.

`refreshAccessToken(refreshToken)` returns a `TokenRefreshResult` discriminated union:

```typescript
type TokenRefreshResult =
  | { ok: true; tokens: OAuthTokens }
  | { ok: false; permanent: boolean; error: string };
```

Permanent error strings: `invalid_grant`, `invalid_client`, `unauthorized_client`.

**On permanent failure:**
1. Set `{ status: "disconnected", disconnectReason: "token_revoked" }` on the integration.
2. Call `notifyDisconnected()` — sends an email to the tenant owner.
3. Return without rethrowing (BullMQ will not retry).

**On transient failure:** throw the error — BullMQ retries according to its configured backoff.

---

### Watch Lifecycle & Renewal

Gmail Pub/Sub watches expire after ~7 days. Two mechanisms keep them alive:

**Inline renewal (emailIngestWorker):** if `watchExpiry < now` when a job runs, the worker calls `registerWatch()` before processing history and updates `historyId` + `watchExpiry`. Errors are logged but do not block ingestion.

**Scheduled renewal (renewExpiringWatches):** runs daily as a BullMQ scheduled job (`gmail-watch-renewal`) on `EMAIL_INGEST_QUEUE`. Finds all integrations with `watchExpiry < now + 24h`, skips any with `status !== "connected"`, and calls `renewWatch()` for each. Errors per-integration are logged but processing continues for others.

Scheduled job registered in `apps/base-app/src/config/scheduledJobs.ts`:
```typescript
{
  name: "gmail-watch-renewal",
  cron: "0 3 * * *",          // daily at 03:00
  queueName: EMAIL_INGEST_QUEUE,
}
```

---

### historyId Invalidation Recovery

Gmail's `history.list` returns `404` when the stored `historyId` is too old (expired). Recovery path in `fetchHistorySince()`:

1. `404` caught → call `registerWatch()` inline.
   - **Success:** return `{ messageIds: [], watchUpdate: { syncStatus: "needsResync" } }`. Worker updates the integration and returns without processing messages this cycle.
   - **Failure:** return `{ messageIds: [], watchUpdate: { syncStatus: "syncError" } }`. Worker throws — BullMQ retries.
2. On the next successful ingest after recovery, `syncStatus` is reset to `"ok"`.

---

### Idempotency

- **Webhook deduplication:** `jobId: "email_ingest_${integrationId}"` ensures only one queued job per integration within the BullMQ delay window. Rapid Pub/Sub pushes collapse into one job.
- **Message deduplication:** `incomingEmails` has a unique index on `{ tenantId, messageId }`. Duplicate inserts (code 11000) are silently ignored.
- **Reconnect deduplication:** the OAuth callback upserts on `{ tenantId, provider, email }` — no duplicate integration documents are created. Connecting a different email address creates a new integration (multi-account support).

### Sending replies (`sendGmailReply`)

`src/providers/gmail/messageSender.ts` builds a plain-text RFC 2822 reply. Header values taken from the inbound email (`To`, `Subject`, `In-Reply-To`, `References`) have CR/LF replaced with spaces so a crafted sender/subject/Message-ID can't inject headers such as `Bcc`. The Gmail API call has a 30 s request timeout. The recipient must pass `isSingleEmailAddress` (exactly one bare `local@domain`: no `,` `;` whitespace, angle brackets, quotes, second `@` or control characters; max 254 chars), otherwise it throws `INVALID_REPLY_RECIPIENT_MESSAGE` without calling Gmail: `From: X <me@a.com, third@b.com>` can't fan a reply out to extra recipients. `@moix197/ai-email`'s `runSendReply` checks the same before sending and marks the draft `failed` with that message.

---

## Data Models

### `emailIntegrations`

Stores per-tenant OAuth connection state and Gmail watch metadata.

| Field | Type | Notes |
|---|---|---|
| `tenantId` | ObjectId | Required, indexed |
| `provider` | `"gmail"` | Enum, extensible |
| `status` | `ConnectionStatus` | `"connected"` \| `"disconnected"` |
| `disconnectReason` | `"token_revoked"` \| `"manual"` | Optional |
| `email` | String | Connected Gmail address |
| `credentials` | Encrypted object | `{ accessToken, refreshToken, tokenExpiry }` |
| `historyId` | String | Last processed Gmail historyId |
| `watchExpiry` | Date | Gmail Pub/Sub watch expiry (~7 days from registration) |
| `scopes` | `[String]` | OAuth scopes granted |
| `syncStatus` | `IntegrationSyncStatus` | `"ok"` \| `"needsResync"` \| `"syncError"` |

Indexes: `{ tenantId, provider, email }` unique · `{ tenantId, status }`

**Encryption:** The `credentials` field is encrypted at rest using `encryptCredentials` / `decryptCredentials` from `@moix197/helpers`. Encryption uses the payment pair (`PAYMENT_ENCRYPTION_KEY` + `PAYMENT_ENCRYPTION_SALT`, or the one derived from `APP_SECRET`), as for merchant accounts; `EMAIL_ENCRYPTION_*` are not used for it. The Mongoose `pre("save")` and `pre("updateOne")` hooks handle both full-object assignment and dot-notation key updates.

### `incomingEmails`

Stores normalized inbound messages. Append-only; never updated after insert except for future phase status transitions.

| Field | Type | Notes |
|---|---|---|
| `tenantId` | ObjectId | Required, indexed |
| `integrationId` | ObjectId | Ref to `emailIntegrations` |
| `integrationEmail` | String | Denormalized email address from the integration, snapshotted at ingest time. Used as the "Account" column in the dashboard for filtering by source account. |
| `provider` | `"gmail"` | Enum, extensible |
| `messageId` | String | Gmail message ID — idempotency key |
| `threadId` | String | Gmail thread ID |
| `from` | `{ email, name }` | Parsed sender |
| `to` | `[{ email, name }]` | Parsed recipients |
| `subject` | String | |
| `bodyText` | String | Plain text, base64url-decoded; cut to `MAX_STORED_BODY_CHARS` (500000) at ingest (no truncation flag stored) |
| `bodyHtml` | String | HTML, base64url-decoded; cut to `MAX_STORED_BODY_CHARS` at ingest |
| `snippet` | String | First 200 chars of Gmail snippet |
| `receivedAt` | Date | Parsed from `Date` header |
| `mailboxStatus` | `MailboxStatus` | `"unread"` → `"read"` → `"archived"` |
| `mailboxFolder` | `"inbox"` \| `"discarded"` | Default `"inbox"`. Set to `"discarded"` by AI pipeline when classified as non-actionable |
| `ingestionStatus` | `EmailIngestionStatus` | `"pending"` → `"processing"` → `"ingested"` \| `"error"` |
| `ingestionError` | String | Optional, set on `"error"` |
| `aiDraftStatus` | null | Reserved for Phase 2 |
| `historyId` | String | historyId at time of ingestion |
| `rawMetadata` | Mixed | `{ labelIds, rawHeaders }` — raw Gmail data |

Indexes: `{ tenantId, messageId }` unique · `{ tenantId, mailboxStatus, receivedAt: -1 }` · `{ tenantId, ingestionStatus }` · `{ tenantId, mailboxFolder, receivedAt: -1 }` · `{ tenantId, mailboxFolder, aiDraftStatus, receivedAt: -1 }` · `{ tenantId, integrationId, receivedAt: -1 }`

---

## Status Types

Defined in `packages/helpers/src/types/statusTypes.ts`:

```typescript
// emailIntegrations.status — existing type
type ConnectionStatus = "connected" | "disconnected"

// emailIntegrations.syncStatus
type IntegrationSyncStatus = "ok" | "needsResync" | "syncError"

// incomingEmails.mailboxStatus
// State machine: unread → read → archived (user-driven, forward-only)
type MailboxStatus = "unread" | "read" | "archived"

// incomingEmails.ingestionStatus
// State machine: pending → processing → ingested | error → pending (retry)
type EmailIngestionStatus = "pending" | "processing" | "ingested" | "error"
```

Helper functions: `isMailboxRead(s)`, `isEmailIngested(s)`, `isEmailFailed(s)`.

---

## API Routes

All routes are thin. Business logic lives in the package or in helpers.

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/email/connect/gmail` | `requireUserWithRole` | Returns Google OAuth URL |
| `GET` | `/api/email/callback/gmail` | Session + state JWT + nonce cookie | Handles OAuth callback, creates/upserts integration |
| `POST` | `/api/update` (generic) | `requireUserWithRole` | Handles disconnect via config `customAction` + `beforeUpdate` hook |
| `POST` | `/api/webhooks/gmail/push` | OIDC Bearer (Google) | Receives Pub/Sub push, enqueues ingest job |

> **Note:** Disconnect no longer has a dedicated route. It uses the platform's generic `/api/update` endpoint, driven by the `emailIntegrations` config (`customAction` with `actionType: "updateField"` + `beforeUpdate` hook). See [Disconnect (Config-Driven)](#disconnect-config-driven).

**Webhook security:** the webhook verifies the Bearer token using `google-auth-library` `OAuth2Client.verifyIdToken()`. The `aud` claim must match `GMAIL_PUBSUB_AUDIENCE` and the `email` claim (verified) must match `GMAIL_PUBSUB_SERVICE_ACCOUNT`; both must be set. Always returns `200` to prevent Pub/Sub retry storms.

---

## Config-Driven Actions (`backendAction`)

The `emailIntegrations` category uses two platform features to integrate OAuth flows into the config-driven UI without custom frontend code:

### `createAction` (page-level header button)

Replaces the default "Create new" button in the category page header. Instead of navigating to a `/new` form page, it calls a backend endpoint and handles the response.

```typescript
// in emailIntegrations config
preventNewItemFromCategoryPage: true,
createAction: {
  label: "Connect Gmail",
  endpoint: "/api/email/connect/gmail",  // backend route to call
  responseAction: "openInNewTab",         // open returned URL in new tab
  responseField: "authUrl",               // key in response.data containing the URL
},
```

**Flow:** Click button → `GET /api/email/connect/gmail?tenantId=...` → response `{ data: { authUrl } }` → `window.open(authUrl, "_blank")` → OAuth completes in new tab → callback broadcasts real-time event → original tab auto-updates.

### `customActions` with `actionType: "backendAction"` (per-item actions)

Works the same as `createAction` but on individual items in the table (via the quick menu). Used for the "Reconnect" action on disconnected integrations.

```typescript
// in emailIntegrations config itemsTable.customActions
{
  label: "Reconnect",
  actionType: "backendAction",
  endpoint: "/api/email/connect/gmail",
  responseAction: "openInNewTab",
  responseField: "authUrl",
  showWhen: { field: "status", equals: "disconnected" },
}
```

**Implementation files:**
- `packages/base-ui/src/helpers/useCustomActionHandler.ts` — handles `backendAction` type (calls endpoint, opens URL)
- `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` — routes `backendAction` through the handler
- `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` — renders `createAction` button in header

### Related: AI Context Section

The `emailIntegrations` config includes a `related` array on `forms.update` that displays an **AI Context** section on each integration's detail page. This allows tenants to attach custom AI instructions (up to 600 characters) per email integration. The related section uses the `aiContexts` category with `scope: "emailIntegrations"` and `scopeId` matching the integration's `_id`.

- One AI context per integration (enforced by `preventDuplicateCreate` hook on `aiContexts`)
- Content is used by the AI email pipeline to customize draft generation tone/style (see `@moix197/ai-email` README)
- Status toggle (`active`/`inactive`) controls whether the context is included in draft generation
- Content is hard-capped at 600 characters by both the config field (`maxLength: 600`) and the Mongoose model. The textarea renders a live counter (gray → orange at 80% → red at 100%).

#### Cascade Behavior

When an `emailIntegrations` document is **hard-deleted**, the platform automatically removes the linked `aiContexts` record via an `afterDelete` hook on the config:

```typescript
afterDelete: [
  {
    type: "deleteItem",
    category: "aiContexts",
    filter: {
      scope: "emailIntegrations",
      scopeId: "_id",   // resolves to the deleted integration's _id
    },
  },
],
```

**Atomicity:** Both the parent delete and the cascade delete run inside a single MongoDB session/transaction (`addItemsWithTransaction` in `apps/base-app/src/app/api/delete/route.ts`). If either operation fails, both are rolled back — no orphaned records, no half-deleted parents.

**Soft-delete safety:** The `Disconnect` custom action uses `actionType: "updateField"` (status change only) — it does NOT trigger `afterDelete`, so disconnecting an integration leaves its AI context intact. Reconnecting later picks up the same context.

**At-most-one guarantee:** The unique compound index `{ tenantId, scope, scopeId }` on `aiContexts` ensures the cascade always removes 0 or 1 records — never more.

**Re-entrancy:** `aiContexts` has no `afterDelete` hook of its own, so there is no risk of cascade loops. If `aiContexts` ever gains its own `afterDelete` hook in the future, verify there is no re-entrancy risk before adding it.

### `customActions` with `actionType: "updateField"` (disconnect)

Standard platform pattern. The "Disconnect" button sets `status: "disconnected"` via the generic `/api/update` endpoint. A `beforeUpdate` lifecycle hook automatically sets `disconnectReason: "manual"`.

```typescript
// in emailIntegrations config
itemsTable.customActions: [{
  label: "Disconnect",
  actionType: "updateField",
  field: "status",
  value: "disconnected",
  showWhen: { field: "status", equals: "connected" },
  confirmModal: { ... },
}],
forms.update.beforeUpdate: [{
  type: "addValue",
  triggerFields: ["status"],
  condition: { path: "status", equals: "disconnected" },
  staticValues: { disconnectReason: "manual" },
}],
```

---

## Worker & Scheduled Jobs

**Worker initialization** — called in `apps/base-app/src/config/setupWorkers.ts`:

```typescript
initializeEmailIngestWorker({
  getDataFromDb,
  updateItemFromDb,
  addItemToDb,
  sendEmails,
  models: basicModels,
});
```

The worker uses dependency injection so all DB calls are testable without a real database.

**Scheduled job** — registered in `apps/base-app/src/config/scheduledJobs.ts`:

```typescript
{
  name: "gmail-watch-renewal",
  cron: "0 3 * * *",
  queueName: EMAIL_INGEST_QUEUE,  // routes to email worker, not default scheduled queue
}
```

The `queueName` field on `ScheduledJob` overrides the default `SCHEDULED_QUEUE` (from `@moix197/mailer/server`), allowing the renewal job to be processed by the email ingest worker rather than the general scheduled worker.

---

## Testing

Tests live in `src/__tests__/`. Run with:

```bash
vitest run packages/email-integrations
```

| Test file | Coverage |
|---|---|
| `messageNormalizer.test.ts` | Pure fn: full message, missing body, multi-recipient, encoded subject, date parsing, snippet truncation |
| `oauth.test.ts` | `refreshAccessToken`: success, `invalid_grant`, `invalid_client`, network error, 503 |
| `notifyDisconnected.test.ts` | Owner found → email sent; no owner → no email; `sendEmail` throws → doesn't propagate |
| `historyFetcher.test.ts` | Single page, multi-page, empty, 404 → `needsResync`, `registerWatch` fails → `syncError` |
| `renewExpiringWatches.test.ts` | Renews connected; skips disconnected; continues on per-integration error; no-op when none expiring |
| `webhookHandler.test.ts` | Valid OIDC → job enqueued; invalid OIDC → no job; missing audience/service account config → no job; wrong service account or unverified email → no job; unknown email → no job; disconnected → no job; queue error → `200`; jobId deduplication |
| `isAutomatedEmail.test.ts` | Pure fn: listUnsubscribe, listId, noreply sender, no-reply, do-not-reply, notifications, mailer, bounce, normal sender, missing from, priority order |
| `emailIngestWorker.test.ts` | Happy path, historyId advance, token expiry, refresh success, permanent failure → disconnected + notify + no-retry, transient → throw, idempotency (11000 skip), watch lapse inline renew, pagination, inbound filter, Layer 1 pre-filter (automated skipped, noreply skipped, non-automated stored, mixed batch) |

All tests use DI mocks (`vi.fn()`) for DB functions. No real DB or Mongoose in unit tests.

---

## Adding a New Email Provider

This section documents the exact steps required to add a second email provider (e.g. Microsoft Outlook / Microsoft Graph) following the same patterns as Gmail.

### Step 1 — Extend the config singleton

In `src/config.ts`, add a new key to `EmailIntegrationsConfig`:

```typescript
export interface EmailIntegrationsConfig {
  gmail: { ... };
  outlook: {            // ← new
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    tenantId: string;   // Azure tenant ID ("common" for multi-tenant)
    webhookSecret: string;
  };
  stateSecret: string;
  encryptionKey: string;
  encryptionSalt: string;
}
```

No other changes needed in `config.ts`.

### Step 2 — Create the provider directory

Mirror the Gmail directory structure under `src/providers/outlook/`:

```
src/providers/outlook/
├── client.ts          ← builds an authenticated MSAL / Graph client from config
├── oauth.ts           ← generateAuthUrl(), exchangeCodeForTokens(), refreshAccessToken(),
│                         revokeToken(), getConnectedEmail()
├── subscriptionManager.ts  ← equivalent of watchManager.ts (Graph change notifications)
├── historyFetcher.ts  ← equivalent of historyFetcher.ts (delta query)
├── messageNormalizer.ts    ← pure fn: Graph message → NormalizedEmail
└── notifyDisconnected.ts   ← copy from gmail, change the log prefix
```

**Key differences from Gmail:**

| Concern | Gmail | Outlook |
|---|---|---|
| OAuth library | `google-auth-library` 11 / `googleapis` 191 (Node ≥22; bump both together) | `@azure/msal-node` + `@microsoft/microsoft-graph-client` |
| Push mechanism | Google Pub/Sub | Microsoft Graph change notifications (webhook per subscription) |
| Watch expiry | ~7 days | Up to 4230 minutes (~3 days) — renew more often |
| History equivalent | `users.history.list` with `startHistoryId` | Delta query: `GET /me/mailFolders/inbox/messages/delta` |
| Token refresh | `refreshAccessToken()` same pattern | MSAL handles refresh internally; check `AuthenticationResult.expiresOn` |
| Permanent error codes | `invalid_grant`, `invalid_client` | `AADSTS70011`, `AADSTS50076`, etc. — add to `isPermanentOAuthError()` |

### Step 3 — Extend `isPermanentOAuthError()` in `src/helpers/token.ts`

Add Outlook-specific permanent error codes:

```typescript
const PERMANENT_OAUTH_ERRORS = [
  // Gmail
  "invalid_grant", "invalid_client", "unauthorized_client",
  // Outlook
  "AADSTS70011", "AADSTS50076", "AADSTS65001",
];
```

### Step 4 — Extend the `provider` enum

Both Mongoose models use `provider: { type: String, enum: ["gmail"] }`. Add `"outlook"` to the enum in:
- `apps/base-app/src/data/models/EmailIntegration.model.ts`
- `apps/base-app/src/data/models/IncomingEmail.model.ts`

Also update the config categories:
- `apps/base-app/src/data/config/emailIntegrations.ts` — add `"outlook"` to any provider field options
- `apps/base-app/src/data/config/incomingEmails.ts` — same

### Step 5 — Add API routes for Outlook

```
apps/base-app/src/app/api/email/connect/outlook/route.ts
apps/base-app/src/app/api/email/callback/outlook/route.ts
apps/base-app/src/app/api/webhooks/outlook/push/route.ts
```

Copy the Gmail routes and substitute the Gmail-specific imports with Outlook equivalents. The state JWT pattern, upsert logic, and `requireUserWithRole` usage are identical — only the provider functions differ.

**Outlook webhook note:** Graph change notifications use a validation handshake on subscription creation (GET request to your webhook URL during subscription setup). Your webhook handler must respond with the `validationToken` query param when it receives one. After validation, subsequent notifications arrive as POST requests.

### Step 6 — Extend the worker

In `src/workers/emailIngestWorker.ts`, add a new job type dispatch:

```typescript
if (jobType === "EMAIL_INGEST") {
  await processEmailIngest(job, config);
} else if (jobType === "OUTLOOK_INGEST") {    // ← new
  await processOutlookIngest(job, config);
} else if (jobType === "gmail-watch-renewal") {
  await renewExpiringWatches({ ... });
} else if (jobType === "outlook-subscription-renewal") {  // ← new
  await renewExpiringOutlookSubscriptions({ ... });
}
```

Create `processOutlookIngest()` following the same steps as `processEmailIngest()`:
1. Load integration (filter by `provider: "outlook"`)
2. Check subscription expiry
3. Refresh token if needed (check MSAL `expiresOn`)
4. Run delta query
5. Normalize and insert messages
6. Advance delta link

### Step 7 — Add `queueAdapter` function for Outlook

In `src/queueAdapter.ts`, add:

```typescript
export async function enqueueOutlookIngest(integrationId: string, deltaLink: string): Promise<void> {
  // same pattern as enqueueEmailIngest, different jobId prefix and type
}
```

### Step 8 — Add renewal scheduled job

In `apps/base-app/src/config/scheduledJobs.ts`:

```typescript
{
  name: "outlook-subscription-renewal",
  cron: "0 */2 * * *",   // every 2h — Graph subscriptions are shorter-lived
  queueName: EMAIL_INGEST_QUEUE,  // local constant from @moix197/email-integrations/server
}
```

### Step 9 — Environment variables

Add Outlook env vars to `apps/base-app/.env.example` and update `setupEmailIntegrations.ts`:

```env
OUTLOOK_CLIENT_ID=
OUTLOOK_CLIENT_SECRET=
OUTLOOK_REDIRECT_URI=https://your-domain.com/api/email/callback/outlook
OUTLOOK_TENANT_ID=common
OUTLOOK_WEBHOOK_SECRET=
```

### Step 10 — Export from `server.ts`

Add the new provider exports:

```typescript
export * from "./src/providers/outlook/client";
export * from "./src/providers/outlook/oauth";
export * from "./src/providers/outlook/subscriptionManager";
export * from "./src/providers/outlook/historyFetcher";
export * from "./src/providers/outlook/messageNormalizer";
export * from "./src/providers/outlook/notifyDisconnected";
```

### Step 11 — Tests

Create `src/__tests__/outlookMessageNormalizer.test.ts`, `outlookOauth.test.ts`, etc. following the same patterns as the Gmail tests. All DB functions must be injected as `vi.fn()` — no real DB or network calls.

### Checklist for new provider

- [ ] `src/providers/<provider>/` directory with all 6 files
- [ ] Provider added to `provider` enum in both Mongoose models
- [ ] Provider config key added to `EmailIntegrationsConfig`
- [ ] Env vars added to `.env.example` and `setupEmailIntegrations.ts`
- [ ] OAuth connect + callback routes created (thin, delegates to package)
- [ ] Webhook route created with appropriate security verification
- [ ] Worker dispatch case added for new job type(s)
- [ ] Renewal scheduled job added with appropriate cron + `queueName`
- [ ] `enqueue*` function added to `queueAdapter.ts`
- [ ] New exports added to `server.ts`
- [ ] Unit tests for normalizer, oauth, history fetcher, and worker
- [ ] Config categories updated if provider appears in dashboard UI
