# Gmail Integration — Phase 1 (AI Email Automation)

## Context
First phase of AI-Assisted Business Email Automation. Wires Gmail inbound email into the platform so subsequent phases (intent classification, AI draft, approval UI) have a reliable data source. The existing `packages/mailer` handles outbound-only (AWS SES) and stays untouched. This phase adds inbound email reception per tenant via Gmail OAuth2 + Google Pub/Sub push notifications and stores normalized messages in a new `incomingEmails` collection.

**Key decisions:**
- Per-tenant OAuth (each business connects their own Gmail, like merchant accounts)
- Push via Google Pub/Sub (real-time, no polling)
- Gmail-only for Phase 1 with `provider` field for future Outlook expansion

---

## Architecture

New `packages/email-integrations` (`@moix197/email-integrations`) — mirrors `packages/payments` shape: one package encapsulates all external email provider logic (OAuth, inbox watching, message ingestion).

**Data flow:** Gmail Pub/Sub push → webhook → BullMQ job → ingest worker → DB

**Runtime config:** `setupEmailIntegrations()` reads Gmail env vars and calls `setEmailIntegrationsConfig()`, which stores them in a module-level singleton inside `packages/email-integrations/src/config.ts`. All provider functions (`generateAuthUrl`, `exchangeCodeForTokens`, etc.) read from this singleton. Called lazily in OAuth routes and during worker initialization.

**New models:** `emailIntegrations` (OAuth tokens encrypted) + `incomingEmails` (normalized inbox)

**New config categories** for both (dashboard + RBAC).

---

## Complete File Map

### New package: `packages/email-integrations/`
```
package.json
server.ts                                    ← public server-only export
src/
  config.ts                                  ← setEmailIntegrationsConfig() / getEmailIntegrationsConfig()
  helpers/
    token.ts                                 ← needsRefresh(), isPermanentOAuthError()
    emailAddress.ts                          ← parseEmailAddress()
    pubsub.ts                                ← decodePubSubPayload()
    index.ts                                 ← barrel re-export
  providers/
    gmail/
      client.ts                              ← builds OAuth2 client from config
      oauth.ts                               ← generateAuthUrl(), exchangeCodeForTokens(), revokeToken(), refreshAccessToken() → TokenRefreshResult
      watchManager.ts                        ← registerWatch(), renewWatch()
      historyFetcher.ts                      ← fetchHistorySince() with pagination + 404 recovery
      messageNormalizer.ts                   ← normalizeMessage() pure fn → incomingEmails shape
      notifyDisconnected.ts                  ← send tenant owner email on token revocation
  renewExpiringWatches.ts                    ← find integrations with watchExpiry < now+24h, renew each
  workers/
    emailIngestWorker.ts                     ← BullMQ worker: handles EMAIL_INGEST (Pub/Sub ingest) + gmail-watch-renewal (recurring renewal) via jobType dispatch
  __tests__/
    messageNormalizer.test.ts
    oauth.test.ts
    notifyDisconnected.test.ts
    historyFetcher.test.ts
    renewExpiringWatches.test.ts
    webhookHandler.test.ts
    emailIngestWorker.test.ts
```

### New app files
```
apps/base-app/src/data/models/EmailIntegration.model.ts
apps/base-app/src/data/models/IncomingEmail.model.ts
apps/base-app/src/data/config/emailIntegrations.ts
apps/base-app/src/data/config/incomingEmails.ts
apps/base-app/src/config/setupEmailIntegrations.ts
apps/base-app/src/app/api/email/connect/gmail/route.ts
apps/base-app/src/app/api/email/callback/gmail/route.ts
apps/base-app/src/app/api/email/integrations/[id]/route.ts
apps/base-app/src/app/api/webhooks/gmail/push/route.ts
```

### Files to Modify
| File | Change |
|---|---|
| `packages/helpers/src/types/statusTypes.ts` | Add `MailboxStatus`, `EmailIngestionStatus`, `IntegrationSyncStatus` + typed helpers |
| `packages/queue/src/types.ts` | Add `EmailIngestJobData` + `GmailWatchRenewalJobData` interfaces; extend `JobData` union |
| `packages/queue/src/config.ts` | Add `EMAIL_INGEST: "email_ingest"` to `QUEUE_NAMES` |
| `apps/base-app/src/data/models/models.ts` | Register both models |
| `apps/base-app/src/data/config/configs.ts` | Register both configs in `basicConfigs` + `dashboardConfig.common` |
| `apps/base-app/src/data/roles/registry.ts` | Add `emailIntegrations:*` + `incomingEmails:read` to `weddings.owner` and `gyms.owner`; add `incomingEmails:read` to `weddings.admin` |
| `apps/base-app/src/config/setupWorkers.ts` | Call `initializeEmailIngestWorker()`; update `registerScheduledJobs()` to use `job.queueName` or `QUEUE_NAMES.SCHEDULED` |
| `apps/base-app/src/config/scheduledJobs.ts` | Add `queueName?: string` to `ScheduledJob` interface; add `gmail-watch-renewal` job with `queueName: QUEUE_NAMES.EMAIL_INGEST` |
| `apps/base-app/package.json` | Add `"@moix197/email-integrations": "*"` |
| `apps/base-app/.env.example` | Add Gmail env vars |

---

## Model Specs

### `EmailIntegration.model.ts`
Replicate encryption middleware from `MerchantAccounts.model.ts` exactly (use `encryptCredentials`/`decryptCredentials` from `@moix197/helpers`).
```
tenantId         required, indexed
provider         enum ["gmail"]
status           ConnectionStatus ("connected" | "disconnected")
disconnectReason enum ["token_revoked", "manual"] | undefined
email            string (connected Gmail address)
credentials      encrypted { accessToken, refreshToken, tokenExpiry }
historyId        string (last processed historyId)
watchExpiry      Date (expires every 7 days)
scopes           [String]
syncStatus       IntegrationSyncStatus (default "ok")
```
Indexes: `{ tenantId: 1, provider: 1, email: 1 }` unique · `{ tenantId: 1, status: 1 }`

### `IncomingEmail.model.ts`
```
tenantId         required, indexed
integrationId    ref EmailIntegration
provider         enum ["gmail"]
messageId        string (Gmail ID — idempotency key)
threadId         string
from             { email, name }
to               [{ email, name }]
subject          string
bodyText         string
bodyHtml         string
snippet          string
receivedAt       Date
mailboxStatus    MailboxStatus (default "unread")
ingestionStatus  EmailIngestionStatus (default "pending")
ingestionError   String | undefined
aiDraftStatus    null  (reserved for Phase 2)
historyId        string
rawMetadata      Mixed (ONLY: labelIds: [String], rawHeaders: { From, To, Subject, Message-ID, Date })
```
Indexes: `{ tenantId: 1, messageId: 1 }` unique · `{ tenantId: 1, mailboxStatus: 1, receivedAt: -1 }` · `{ tenantId: 1, ingestionStatus: 1 }`

---

## Status Types (for `statusTypes.ts`)

```typescript
export const MailboxStatusValues = ["unread", "read", "archived"] as const;
export type MailboxStatus = (typeof MailboxStatusValues)[number];
// State machine: unread → read → archived (user actions, forward-only)

export const EmailIngestionStatusValues = ["pending", "processing", "ingested", "error"] as const;
export type EmailIngestionStatus = (typeof EmailIngestionStatusValues)[number];
// pending → processing → ingested | error → pending (retry)

export const IntegrationSyncStatusValues = ["ok", "needsResync", "syncError"] as const;
export type IntegrationSyncStatus = (typeof IntegrationSyncStatusValues)[number];

export const isMailboxRead = (s: MailboxStatus): boolean => s !== "unread";
export const isEmailIngested = (s: EmailIngestionStatus): boolean => s === "ingested";
export const isEmailFailed = (s: EmailIngestionStatus): boolean => s === "error";

// ConnectionStatus already exists in statusTypes.ts — used by EmailIntegration.status
```

---

## Key Implementation Details

**OAuth callback is unauthenticated** — use state JWT signed with `EMAIL_INTEGRATION_STATE_SECRET` carrying `{ tenantId, userTenantId, nonce }`. Use `generateInviteToken()` from `@moix197/helpers` for the nonce.

**Reconnect behavior** (same `{ tenantId, provider, email }` doc already exists): upsert, set `status → "connected"`, replace credentials, clear `disconnectReason`, reset `syncStatus → "ok"`, call `registerWatch()` for fresh baseline.

**Webhook always returns 200** — non-2xx triggers aggressive Pub/Sub retries. Enqueue with `jobId: \`email_ingest:${integrationId}\`` + `delay: 2000` for deduplication. Log all errors silently.

**OIDC verification on webhook** — verify Bearer token via Google's JWKS. The `aud` claim must match `GMAIL_PUBSUB_AUDIENCE`. Use `google-auth-library` `OAuth2Client.verifyIdToken()`.

**Token refresh** — check `needsRefresh(tokenExpiry)` before every Gmail API call. `refreshAccessToken()` returns `TokenRefreshResult` discriminated union:
```typescript
type TokenRefreshResult =
  | { ok: true; tokens: OAuthTokens }
  | { ok: false; permanent: boolean; error: string };
```
Permanent errors (`invalid_grant`, `invalid_client`, `unauthorized_client`): set integration `status: "disconnected"`, `disconnectReason: "token_revoked"`, call `notifyDisconnected()`, return (no retry). Transient errors: throw (BullMQ retries).

**historyId baseline** — store `historyId` returned by `gmail.users.watch()` on first connect. Each ingest job calls `users.history.list({ startHistoryId })` with pagination; updates `historyId` to value from push notification after all pages processed.

**historyId invalidation recovery** — when `history.list()` returns 404: call `registerWatch()` inline → update `{ historyId, watchExpiry, syncStatus: "needsResync" }` → return empty list. If `registerWatch()` also fails → `{ syncStatus: "syncError" }` → throw. On next successful ingest → `{ syncStatus: "ok" }`.

**Inbound filter** — only process `MESSAGES_ADDED` history records with `INBOX` label, excluding `SENT` and `DRAFT`:
```typescript
function isInboundMessage(labelIds: string[]): boolean {
  return labelIds.includes("INBOX") && !labelIds.includes("SENT") && !labelIds.includes("DRAFT");
}
```

**Idempotency** — catch Mongoose duplicate key error (code 11000) on `incomingEmails` insert → skip silently.

**Watch lapses** — if `watchExpiry < now` inside the ingest worker, renew inline before processing history.

**Watch renewal** — `renewExpiringWatches.ts` only processes integrations where `status === "connected"`. Use `isConnected()` from `@moix197/helpers`.

**Helpers to reuse from `@moix197/helpers`** — `encryptCredentials`, `decryptCredentials`, `isEncrypted`, `generateInviteToken`, `processInBatches`, `isConnected`.

**Pub/Sub tenant resolution** — all tenants share a single Pub/Sub topic. The webhook handler: (1) decodes Pub/Sub payload → extracts `emailAddress`, (2) queries `emailIntegrations` by `{ email: emailAddress, status: "connected" }` to find the matching tenant/integration, (3) if no match → log warning + return 200 (no job enqueued).

**Webhook handler** — extract core logic into pure `handleGmailPush(rawBody, authHeader, deps)` function for testability; route file just calls it.

---

## Environment Variables

```
GMAIL_CLIENT_ID=
GMAIL_CLIENT_SECRET=
GMAIL_REDIRECT_URI=https://your-domain.com/api/email/callback/gmail
GMAIL_PUBSUB_TOPIC=projects/YOUR_GCP_PROJECT/topics/gmail-push
GMAIL_PUBSUB_AUDIENCE=https://your-domain.com/api/webhooks/gmail/push
EMAIL_INTEGRATION_STATE_SECRET=
EMAIL_ENCRYPTION_KEY=
EMAIL_ENCRYPTION_SALT=
```

Credentials encrypted with dedicated `EMAIL_ENCRYPTION_KEY` / `EMAIL_ENCRYPTION_SALT` (do not reuse payment keys).

---

## One-time GCP Setup (not code)
1. Create GCP project + enable Gmail API + Cloud Pub/Sub
2. Create Pub/Sub topic `gmail-push`
3. Create push subscription → target `GMAIL_PUBSUB_AUDIENCE`
4. Grant `gmail-api-push@system.gserviceaccount.com` Pub/Sub Publisher role on topic

---

## Build Sessions

Each session is self-contained: build it, verify it works, mark done, move on.

---

### Session 1 — Foundation: Types & Queue [DONE]

**Goal:** Lay the type groundwork everything else depends on.

**Changes:**
- `packages/helpers/src/types/statusTypes.ts` — add `MailboxStatus`, `EmailIngestionStatus`, `IntegrationSyncStatus` + typed helpers
- `packages/queue/src/types.ts` — add `EmailIngestJobData` interface + extend `JobData` union
- `packages/queue/src/config.ts` — add `EMAIL_INGEST: "email_ingest"` to `QUEUE_NAMES`

**Verify:**
```bash
turbo build --filter=@moix197/helpers --filter=@moix197/queuGe
```
TypeScript compiles with no errors.

---

### Session 2 — Models [DONE]

**Goal:** Define both Mongoose models and register them.

**Changes:**
- Create `apps/base-app/src/data/models/EmailIntegration.model.ts` (encryption middleware from `MerchantAccounts.model.ts`)
- Create `apps/base-app/src/data/models/IncomingEmail.model.ts`
- `apps/base-app/src/data/models/models.ts` — register both

**Verify:**
```bash
turbo build --filter=base-app
```
App builds. No TS errors on model imports.

---

### Session 3 — Configs & RBAC [DONE]

**Goal:** Dashboard categories and permissions wired.

**Changes:**
- Create `apps/base-app/src/data/config/emailIntegrations.ts`
- Create `apps/base-app/src/data/config/incomingEmails.ts`
- `apps/base-app/src/data/config/configs.ts` — register both in `basicConfigs` + `dashboardConfig.common`
- `apps/base-app/src/data/roles/registry.ts` — add `emailIntegrations:*` + `incomingEmails:read` to owners; `incomingEmails:read` to weddings.admin

**Verify:**
Start dev server. Log in as an owner → both `emailIntegrations` and `incomingEmails` appear in the dashboard sidebar/nav.

---

### Session 4 — `packages/email-integrations` Package Scaffold [DONE]

**Goal:** Full package skeleton compiles; Gmail OAuth flow works end-to-end.

**Changes:**
- `packages/email-integrations/package.json`
- `packages/email-integrations/server.ts`
- `src/config.ts`
- `src/helpers/token.ts`, `emailAddress.ts`, `pubsub.ts`, `index.ts`
- `src/providers/gmail/client.ts`
- `src/providers/gmail/oauth.ts` (with `TokenRefreshResult` discriminated union)
- `src/providers/gmail/watchManager.ts`
- `apps/base-app/package.json` — add `"@moix197/email-integrations": "*"`
- `apps/base-app/src/config/setupEmailIntegrations.ts`
- `apps/base-app/src/app/api/email/connect/gmail/route.ts`
- `apps/base-app/src/app/api/email/callback/gmail/route.ts`
- `apps/base-app/src/app/api/email/integrations/[id]/route.ts`

**Fixes applied during session:**

1. **`apps/base-app/src/data/models/EmailIntegration.model.ts`** — Added Case 2 to the `pre("updateOne")` hook. `updateItemFromDb` calls `flattenUpdateObject()` which expands `credentials: {...}` into dot-notation keys (`credentials.accessToken`, etc.). The original hook only handled Case 1 (plain `$set.credentials` object). Without Case 2, MongoDB threw `Cannot create field 'accessToken' in element {credentials: "<encrypted>"}` on reconnect. Fix: collect all `credentials.*` keys, fetch + decrypt existing doc, merge, remove dot-notation keys, re-encrypt whole object into `$set.credentials`.

2. **`apps/base-app/src/config/setupEmailIntegrations.ts`** — Added fallbacks to existing Google OAuth credentials: `GMAIL_CLIENT_ID ?? GOOGLE_CLIENT_ID` and `GMAIL_CLIENT_SECRET ?? GOOGLE_CLIENT_SECRET`. The env vars for Gmail were placeholders; the NextAuth Google credentials (same GCP app) work fine for Gmail OAuth too.

**Verify:**
1. `turbo build --filter=@moix197/email-integrations` — package builds
2. Hit `/api/email/connect/gmail` → receives OAuth URL
3. Complete OAuth flow → `emailIntegrations` doc created with `status: "connected"` in DB
4. DELETE `/api/email/integrations/:id` → doc updated to `status: "disconnected"`, `disconnectReason: "manual"`
5. Re-connect with same Gmail → existing doc updated (no duplicate created) ✓

---

### Session 5 — Ingest Pipeline + Fixes [DONE]

**Goal:** History fetching, message normalization, worker, webhook — plus fixes for encryption keys and connect guard.

**Fixes to already-built code:**
- `apps/base-app/src/config/setupEmailIntegrations.ts` — switch `PAYMENT_ENCRYPTION_KEY` → `EMAIL_ENCRYPTION_KEY`, `PAYMENT_ENCRYPTION_SALT` → `EMAIL_ENCRYPTION_SALT`
- `apps/base-app/src/app/api/email/connect/gmail/route.ts` — before generating OAuth URL, query `emailIntegrations` for existing `{ tenantId, provider: "gmail", status: "connected" }`. If found, throw `"A Gmail account is already connected. Disconnect it first."`

**New files:**
- `packages/email-integrations/src/providers/gmail/historyFetcher.ts` (pagination + 404 recovery)
- `packages/email-integrations/src/providers/gmail/messageNormalizer.ts` (pure function)
- `packages/email-integrations/src/providers/gmail/notifyDisconnected.ts`
- `packages/email-integrations/src/workers/emailIngestWorker.ts` — dispatches `EMAIL_INGEST` (Pub/Sub ingest) and `gmail-watch-renewal` (recurring renewal) by `jobType` field
- `apps/base-app/src/app/api/webhooks/gmail/push/route.ts` (extract `handleGmailPush` pure handler)

**Modified files:**
- `apps/base-app/src/config/setupWorkers.ts` — add `initializeEmailIngestWorker()` call; update `registerScheduledJobs()` to use `job.queueName || QUEUE_NAMES.SCHEDULED`

**Verify:**
1. Pub/Sub push with valid OIDC → job enqueued → `incomingEmails` doc created
2. Duplicate push → no duplicate (idempotency)
3. Invalid OIDC → 200, no job
4. Token refresh on expired credentials
5. Connect route rejects duplicate Gmail connections

---

### Session 6 — Watch Renewal [DONE]

**Goal:** Scheduled renewal, entirely within email-integrations (no mailer changes).

**New files:**
- `packages/email-integrations/src/renewExpiringWatches.ts`

**Modified files:**
- `apps/base-app/src/config/scheduledJobs.ts` — add `queueName?: string` to `ScheduledJob` interface + `gmail-watch-renewal` job entry with `queueName: QUEUE_NAMES.EMAIL_INGEST`
- `packages/queue/src/types.ts` — add `GmailWatchRenewalJobData`

**NOT modified:** `packages/mailer/` — zero changes

**Verify:**
1. `watchExpiry = yesterday` + `status = "connected"` → renewed
2. `status = "disconnected"` → skipped

---

### Session 7 — Tests [DONE]

**Goal:** All 7 unit test files pass.

**Changes (all in `packages/email-integrations/src/__tests__/`):**

| Test file | What it covers |
|---|---|
| `messageNormalizer.test.ts` | Pure fn: full message, missing body, multi-recipient, encoded subject, date parsing, snippet truncation, name parsing |
| `oauth.test.ts` | `refreshAccessToken`: success, `invalid_grant`, `invalid_client`, network error, 503 |
| `notifyDisconnected.test.ts` | Owner found → email sent; no owner → no email; sendEmail throws → doesn't propagate |
| `historyFetcher.test.ts` | Single page, multi-page, empty, 404 → needsResync, registerWatch fails → syncError |
| `renewExpiringWatches.test.ts` | Renews connected; skips disconnected; continues on error; no-op when nothing expiring |
| `webhookHandler.test.ts` | Valid OIDC → job enqueued; invalid OIDC → no job; unknown email → no job; disconnected → no job; queue error → 200 still returned; jobId deduplication |
| `emailIngestWorker.test.ts` | Happy path, historyId update, token expiry check, token refresh success, permanent failure → disconnected + notify + no retry, transient failure → throw, idempotency (11000 skip), watch lapse inline renew, pagination, inbound filter (SENT/DRAFT/LABELS_ADDED skipped), status field transitions |

**Verify:**
```bash
vitest run packages/email-integrations
```
All tests pass.

---

### Session 8 — Env Vars & Final Wiring [ ]

**Goal:** Everything documented, dev environment ready.

**Changes:**
- `apps/base-app/.env.example` — add Gmail vars + `EMAIL_ENCRYPTION_KEY` + `EMAIL_ENCRYPTION_SALT`

**Verify (end-to-end smoke test):**
1. Connect Gmail → `emailIntegrations` doc with `status: "connected"`
2. Pub/Sub push → job enqueued → `incomingEmails` doc created
3. Repeat push → count unchanged (idempotency)
4. Set `watchExpiry = yesterday` → trigger renewal job → updated to +7 days
5. Set `tokenExpiry = past` → trigger ingest → tokens refreshed in DB
6. Simulate `invalid_grant` → `status: "disconnected"`, `disconnectReason: "token_revoked"`, owner email sent
7. Disconnected integration excluded from watch renewal
8. `vitest run packages/email-integrations` — all green

---

### Session 9 — Documentation [DONE]

**Goal:** Comprehensive developer documentation in the package so future contributors know how it works and how to add new providers.

**Changes:**
- `packages/email-integrations/README.md` — created

**Contents:**
- Architecture overview and data flow diagram
- Full package structure with file-level descriptions
- All exported interfaces and types
- Environment variables and config singleton usage
- One-time GCP setup steps
- Detailed how-it-works sections: OAuth connect flow, ingest pipeline, token refresh, watch lifecycle & renewal, historyId invalidation recovery, idempotency
- Data model field reference for both collections
- Status type state machines
- API route table
- Worker and scheduled job documentation
- Step-by-step guide for adding a new email provider (Outlook walkthrough) with provider comparison table and a checklist
