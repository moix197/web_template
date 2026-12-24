# @moix197/ai-email

AI email classification and draft generation pipeline. **Delegates LLM operations to `@moix197/ai`** for classification, generation, and validation. This package owns email-specific logic: pre-classification rules, intent definitions, context assembly from DB, formatting, Gmail integration, queue orchestration, and adapter types that map generic AI results to MongoDB field names.

---

## Exports

Two entry points:

| Import path | Use case |
|---|---|
| `@moix197/ai-email` | Types only — safe in client and server |
| `@moix197/ai-email/server` | Pipeline workers, orchestrator, queue adapter — **server only** |

Never import `@moix197/ai-email/server` in client components.

Document and payload types (`AiEmailDraft`, `AiContext`, `AiPipelineJobData` / `AiPipelineWorkerJobData`) and the injected DB function types (`FindOneAndUpdateInDbFn`, `DeleteItemFromDbFn`) are exported from both entry points. `OrchestratorDeps` reuses `GetDataFromDbFn` / `AddItemToDbFn` / `UpdateItemFromDbFn`, and the pipeline reads `IncomingEmail` / `EmailIntegration`, all from `@moix197/email-integrations`.

### Server exports (`@moix197/ai-email/server`)

| Export | Description |
|---|---|
| `setAiEmailConfig(config)` / `getAiEmailConfig()` | Set / read the `AiEmailConfig` singleton |
| `AI_PIPELINE_QUEUE` | Queue name of the pipeline jobs (`"ai_pipeline"`) |
| `initializeAiPipelineWorker(config: AiPipelineWorkerConfig)` | Registers the queue worker: runs the pipeline steps, `ai-stalled-recovery` and `ai-email-cleanup` jobs with per-tenant fairness. Optional `isTenantFeatureEnabled(tenantId)` (type `TenantFeatureCheck`; the app passes its per-industry `aiEmail` check): a tenant-scoped `AI_*` job whose tenant lacks the feature returns before `acquireTenantSlot` and any LLM call (no error, no retry; a rejecting check fails the job so it retries). `ai-stalled-recovery` and `ai-email-cleanup` never check it; jobs recovery re-enqueues for such tenants are dropped by the gate. Absent: every tenant has `aiEmail` |
| `enqueueAiClassify` / `enqueueAiBuildContext` / `enqueueAiGenerateDraft` / `enqueueAiValidate` | Enqueue one pipeline step job for `{ incomingEmailId, tenantId, integrationId }` |
| `runClassification` / `runContextBuild` / `runDraftGeneration` / `runValidation` | Orchestrator step functions, take job data + `OrchestratorDeps` |
| `recoverStalledDrafts(deps)` | Stall sweep (see below) |
| `classifyIntent(email, client, model, hints?)` | LLM classification of an `EmailInput` mapped to `EmailClassificationResult` |
| `resolveMaxBodyChars()` / `resolveClassifyMaxBodyChars()` | Read the body-size env limits (see Configuration) |
| `DEFAULT_MAX_BODY_CHARS` / `DEFAULT_CLASSIFY_MAX_BODY_CHARS` | Defaults for those limits (8000 / 2000) |
| `DEFAULT_CONTEXT_SCOPES` | Default per-category sender scope rules |

---

## Pipeline Overview

Each incoming email goes through four sequential stages, each backed by a BullMQ queue job:

```
Ingest → [classify] → [build-context] → [generate-draft] → [validate]
```

1. **Pre-classify** (deterministic, no LLM) — checks content type, list headers, and sender pattern. If matched and intent is in `skipIntents`, the draft is written as `skipped`, the email is moved to the Discarded mailbox (`mailboxFolder: "discarded"`), and no further jobs are enqueued.
2. **Classify** — calls `classify()` from `@moix197/ai/server` with email-specific `EMAIL_INTENT_DEFINITIONS`. Maps generic `ClassificationResult` to `EmailClassificationResult` (preserving MongoDB field names). If intent is in `skipIntents`, the email is moved to Discarded and stops here.
3. **Build context** — assembles a **sender-scoped** data snapshot (see [Context scoping](#context-scoping-and-prompt-safety)): the sender's contact, that contact's related records, tenant catalog data, and the sender's own earlier messages in this mailbox thread. Also loads the per-integration AI context from `aiContexts` (if one exists with `status: "active"`) and stores it as `aiContextContent` on the snapshot.
4. **Generate draft** — calls `generateResponse()` from `@moix197/ai/server` with email context converted to generic `ContextBlock[]` and `aiContextContent` passed as `userContext`. Maps generic `GenerationResult` to `DraftResult` (preserving MongoDB field names).
5. **Validate** — calls `validateResponse()` from `@moix197/ai/server` with explicit field mapping from MongoDB document to generic type, plus `findUnverifiedContactDetails()` (see below) and `stripUntrustedMarkerLines()` (`src/pipeline/markerEchoCheck.ts`: marker-shaped draft lines, `[BEGIN|END … untrusted content …` or a line starting (after optional punctuation, symbols such as `>`/`=`/`|`/backtick, or digits like `1.`) with `BEGIN|END UNTRUSTED CONTENT`, with or without the nonce, any case/spacing/`_`/invisible characters, are removed from the stored `draftReply` and reported as an `untrusted_marker_in_reply` violation quoting the removed lines (at most 5, each cut to 200 chars); sentences that merely mention "untrusted content" are kept; the other checks run on the cleaned reply). Checks draft against tenant policy rules before marking it `ready`. Violations are stored on the draft as `"<type>: <message>"` strings (`policyViolations` is `[String]`).

LLM client is created via `createLlmClient()` from `@moix197/ai/server`.

---

## Context Scoping and Prompt Safety

`buildContext` (`src/pipeline/contextBuilder.ts`) never reads a context category tenant-wide. Each category in `contextCategories` needs a sender scope rule (`ContextScopeRule`); `DEFAULT_CONTEXT_SCOPES` covers the shipped categories and `AiEmailPipelineConfig.contextScopes` can add/override rules, `industryContextScopes` for one industry only (the product folder's `aiEmail` setting fills it). The kinds:

| Category | Rule | Filter (always plus `tenantId`) |
|---|---|---|
| `contacts` | `contact` | `{ _id: senderContact._id }` |
| `invoices` | `senderEmail` | `{ billToEmail: senderContact.email }` |
| `plans`, `addons` | `catalog` | `{}` (tenant product data) |
| an industry's record, e.g. `repairs` | `contactRef` | `{ "contacts.contactId": senderContact._id }` |
| something on that record, e.g. `applied_plans` | `scopedTo: repairs` | `{ scope: "repairs", scopeId: { $in: <sender's repair ids> } }` |

- The sender contact is looked up by `tenantId` and the address, ignoring capitals. Unknown sender → no CRM context (only `catalog` categories). Several contacts with the address: the one spelled exactly the same, or none; `scopedTo` records are then never read.
- **Fields** (`src/pipeline/contextRules.ts`): a rule with `fields` sends only those: `"status"`, or `"sessions.label"` for a value inside a list, which becomes one text (entries with `isActive: false` are left out). Dates become ISO text; ids, whole lists and nested records are never copied. Core's rules all have them, so a new field of a contact, invoice, plan or add-on stays out until it is listed in `DEFAULT_CONTEXT_SCOPES`; of a contact only the names, `kind`, `email` and phone numbers are sent. A rule without `fields` sends the record without notes (any name with "note" in it), ids and the workspace, at any depth; it goes by the name (ids also by their form, 24 hexadecimal characters), so `remarks` is sent. Fields in `omit` are never sent. A list text over `maxCharsPerItem` is cut between two entries, or inside the first when that alone is too long, and ends in `…`.
- The same limits are applied again when the prompt is built (`limitContextData`), because writing a draft again reuses the stored `contextSnapshot`, which may be from an older version. A list that is already one text there keeps the values that were named when it was stored.
- `details: { category, idField, savedIn?, fields }` of a `scopedTo` rule adds fields of the `catalog` record whose id is in `idField` (what a sold plan includes); any other category is not read. With `savedIn`, a record that holds its own copy in that field uses the copy, and the catalog is asked only for the others.
- A category with no rule is not queried (fail closed, logs a warning). `applied_plans` and other records on a parent need a rule from their industry.
- Thread history is limited to the same mailbox (`integrationId`) and to messages from the sender.
- In the prompt, Contact Info, Context Data and Thread History are `trusted: false` blocks: wrapped in `[BEGIN UNTRUSTED CONTENT <nonce> — …]` markers (random per-prompt nonce of fixed length, so budget fitting stays deterministic), with marker look-alikes inside data neutralized, and system rules telling the model not to follow instructions inside them and not to reveal other people's details (see `@moix197/ai` `buildGenerationPrompt`).
- `findUnverifiedContactDetails(draft, sources)` (`src/pipeline/contactDetailsCheck.ts`) flags email addresses and phone numbers (7–15 digits) in the draft that appear in neither the context nor the email as the model saw them (validation recomputes the fitted draft prompt: capped body, trimmed context, headers); the draft still becomes `ready` with an `unverified_contact_details` policy violation for the reviewer. **Only emails and phone numbers are checked** (not URLs, IBANs or addresses). Emails match exactly (case-insensitive). A draft phone is known when the sources hold the same digits, or a phone-shaped token (leading `+` or separators, not a date) that differs only by a 1–3 digit country code or leading zeros; bare digit runs (order numbers, ids) and dates match only exactly. Extractors are linear on adversarial input, and phone matching indexes the known numbers (with their country-code suffix forms) in Sets once (`createKnownPhoneMatcher`), so it is linear too.

---

## Approval Gate and Sending

Users move a draft through its review states only via the generic update route (`aiEmailDrafts` header actions). The server enforces the allowed transitions in the `aiEmailDrafts` `beforeUpdate` `validateStatusTransition` hook, using `AI_DRAFT_USER_TRANSITIONS` from `@moix197/helpers`:

| From | To |
|---|---|
| `ready` | `approved`, `rejected`, `regenerating` |
| `approved` | `sending`, `rejected` |
| `rejected` | `approved` |
| `failed` | `regenerating` |

Resting statuses also allow a self-transition (the form re-submits the current status). Everything else is rejected with an error before any hook runs, so `sending` (which enqueues `AI_SEND_REPLY`) is reachable only from `approved`, and `sending -> sending` / `regenerating -> regenerating` can't enqueue a job twice. Who may change `status` at all is controlled by the roles registry (`aiEmailDrafts` update permission / `fieldPermissions`).

`runSendReply` sends at most once per approval: it atomically claims the draft with `{ _id, tenantId, status: "sending", sentMessageId: null, sendClaimedAt: null }` → `{ status: "sending_in_progress", sendClaimedAt: now }`. A draft put back to `sending` by a stale concurrent update can't be claimed again; only `regenerating` clears `sendClaimedAt`. After Gmail accepts the reply the draft is never marked `failed`: `sent` + `sentMessageId` is written (falling back to a minimal write without the audit entry); a non-null `sentMessageId` blocks every later claim, even after regenerate. If no write succeeds the job throws with an error log naming draft, tenant and Gmail message id, and stall recovery later marks it `failed` with "Send outcome unknown". Pipeline writes accept the job `tenantId` as an ObjectId or hex string and reject anything else.

**Stall recovery** (`recoverStalledDrafts`, every sweep): drafts in an intermediate status untouched for 10 min are re-enqueued at their stage. The retry write is a compare-and-set on the `status`, `retryStage` and `retryCount` the sweep read; if it matches nothing (the draft moved on, or another sweep counted it) the draft is not re-enqueued. `retryCount` counts retries per stage (reset when the stage changes; > 8 → `failed`); `totalRetryCount` counts them across stages (`MAX_TOTAL_RETRY_COUNT` = 20 → `failed` with "Exceeded max total stalled retries across pipeline stages (N)"), so a draft bouncing between stages cannot retry forever. `totalRetryCount` is system-written only (not in any role's `fieldPermissions`) and reset to 0 by a user regenerate. The mark-failed write is a compare-and-set on the stalled `status`.

---

## Notifications

### "AI Draft Ready" notification

When `runValidation` transitions a draft to `"ready"`, the orchestrator enqueues a `SEND_NOTIFICATION` job on the `notifications` BullMQ queue so tenant owners/admins know a draft is ready for review.

| Property | Value |
|---|---|
| **Recipients** | Active `owner` and `admin` roles on the tenant (filtered by `status: "active"` in `resolveRecipients`) |
| **Sender** | System — `senderId: null`, `senderDisplay: null`. UIs should render gracefully (e.g., "System"). |
| **Title** | `"AI Draft Ready"` |
| **Message** | `"AI draft ready for: {subject}"` (falls back to `"(no subject)"` when the email has no subject) |
| **linkTo** | `incomingEmails` / `incomingEmailId` — clicking the notification opens the originating email |
| **Dedup key** | `aiDraft:ready:<draftId>` — paired with the partial unique compound index `(recipientId, deduplicationKey)` on the `notifications` collection |
| **Failure mode** | Fire-and-forget. Wrapped in `try/catch`; a queue or DB failure logs an error but does **not** block the pipeline or change the draft status. |

**Idempotency**: because the dedup key is per-`draftId`, stall recovery re-entering `runValidation` for the same draft does **not** double-notify — the duplicate insert hits the unique index and is silently skipped inside the notification worker (MongoDB error code `11000`). See [`@moix197/server-helpers` → notification worker](../server-helpers/README.md#srcworkersnotificationworkerts--notification-background-worker) for the full idempotency contract.

> **Known limitation**: draft regeneration reuses the same `draftId`, so the dedup key is unchanged and regeneration does not fire a fresh notification. Documented in `plans/email_notifications.md` — left as-is for v1.

### New email notification

Incoming emails also trigger notifications, but that path is config-driven rather than code-driven: `apps/base-app/src/data/config/incomingEmails.ts` declares a `sendNotification` hook in `afterNew` that fires on every successful insert. The hook uses the same queue + worker path (`NOTIFICATION_QUEUE` → `processNotificationJob` → `buildNotifications`), so both notification sources share one execution pipeline.

### Shared infrastructure

Both notification paths rely on `buildNotifications` from `@moix197/server-helpers` for recipient resolution, display lookup, and record shape. The AI pipeline package does not depend on `@moix197/server-helpers` directly — it enqueues via `QueueManager.addJob("notifications", "SEND_NOTIFICATION", payload)` and the worker (which lives in `server-helpers`) owns the build + insert logic.

---

## Per-Integration AI Context

Tenants can attach custom AI instructions to each email integration via the `aiContexts` collection (scope/scopeId pattern). These instructions are injected into the LLM prompt alongside the industry tone, allowing per-integration customization (e.g., "Always mention our service packages", "Respond formally").

**How it flows through the pipeline:**

1. **Context-build stage** (`runContextBuild`) — queries `aiContexts` for `{ tenantId, scope: "emailIntegrations", scopeId: integrationId, status: "active" }`. Stores the result as `aiContextContent` (string or null) on the `contextSnapshot`.
2. **Draft generation stage** (`runDraftGeneration`) — reads `aiContextContent` from the snapshot and passes it as `userContext` to `generateDraft()` → `generateResponse()` in `@moix197/ai`.
3. **In the prompt** — `userContext` is sandboxed between `[BEGIN ACCOUNT OWNER CONTEXT]` / `[END ACCOUNT OWNER CONTEXT]` markers, after the `Tone:` line and before security rules. The LLM treats it as preference hints only.

**Failure handling:** If the `aiContexts` query fails, the pipeline falls back to `aiContextContent: null` and logs a warning. The pipeline never fails because of a missing or broken AI context — drafts are generated with industry tone only.

**Character limit:** AI context content is capped at 600 characters (~120-150 tokens), configurable via `maxAiContextChars` in `AiEmailConfigShape`.

---

## Adapter Types

This package defines two adapter types that bridge generic AI results to email-specific MongoDB field names:

**`EmailClassificationResult`** — maps from `@moix197/ai`'s `ClassificationResult`:
| Generic field | Email field | Why |
|---|---|---|
| `confidence` | `intentConfidence` | MongoDB document field name |
| `language` | `detectedLanguage` | MongoDB document field name |

**`DraftResult`** — maps from `@moix197/ai`'s `GenerationResult`:
| Generic field | Email field | Why |
|---|---|---|
| `response` | `draftReply` | MongoDB document field name |
| `confidence` | `confidenceScore` | MongoDB document field name |

These adapter types live in `src/types.ts`.

---

## Pre-Classifier

`src/pipeline/preClassifier.ts` — pure function, no side effects, no LLM call.

```typescript
preClassify(input: PreClassifyInput): PreClassifyResult | null
```

Rules (first match wins):

| Rule | Condition | Intent | Confidence |
|---|---|---|---|
| `content_type_calendar` | `contentTypes` includes `text/calendar` | `calendar_invite` | 0.95 |
| `list_header` | `listUnsubscribe` or `listId` is truthy | `newsletter` | 0.90 |
| `noreply_sender` | `from` matches `/^no-?reply@|^notifications?@/i` | `newsletter` | 0.80 |

Returns `null` if no rule matches → proceeds to LLM classification.

**Notes:**
- `mailer-daemon@` is intentionally excluded — bounce notifications are operationally significant.
- `confidence` on `PreClassifyResult` is for audit display only. It is not compared against `confidenceThreshold` and does not gate routing. Routing is determined solely by whether the intent is in `skipIntents`.
- Pre-classified drafts will have null `llmTokensUsed`, `llmProvider`, and `llmModel` (LLM never ran).
- `detectedLanguage` will be null for pre-classified drafts.

---

## Intent Types

Defined in `@moix197/helpers/src/types/aiEmailTypes.ts`:

| Intent | Description |
|---|---|
| `inquiry` | Potential/existing client asking about services, pricing, availability |
| `booking_request` | Client wanting to book/reserve/schedule |
| `cancellation` | Client wanting to cancel existing booking |
| `complaint` | Client expressing dissatisfaction |
| `payment_question` | Client asking about invoices/payments/refunds |
| `rescheduling` | Client wanting to change date/time |
| `feedback` | Client sharing positive/constructive feedback |
| `follow_up` | Continuation of existing conversation with a client |
| `vendor_outreach` | Someone selling to the business, not buying |
| `calendar_invite` | Calendar invitations, meeting requests, event RSVPs |
| `newsletter` | Newsletters, mailing lists, marketing, automated notifications |
| `unrelated` | No connection to business clients/projects/operations |
| `spam` | Unsolicited commercial email, phishing, junk |
| `unknown` | Genuinely unclassifiable (should be rare) |

All 14 intent definitions (with descriptions) are owned by this package in `EMAIL_INTENT_DEFINITIONS` within `src/pipeline/intentClassifier.ts` and passed to `@moix197/ai`'s `classify()` function.

**Skipped by default** (`skipIntents`): `spam`, `vendor_outreach`, `calendar_invite`, `newsletter`, `unrelated`

---

## Configuration

Set at startup via `setupAiEmail()` in `apps/base-app/src/config/setupAiEmail.ts`. This function initializes both:
- **`@moix197/ai` config** via `setAiConfig()` — LLM connection (`apiKey`, `baseUrl`)
- **`@moix197/ai-email` config** via `setAiEmailConfig()` — pipeline-specific settings

**`AiEmailConfig`** — LLM connection and limits:

| Field | Description |
|---|---|
| `enabled` | Master on/off switch |
| `apiKey` | LLM provider API key |
| `baseUrl` | OpenAI-compatible base URL |
| `classificationModel` | Model for intent classification |
| `draftModel` | Model for draft generation |
| `confidenceThreshold` | Minimum confidence to auto-draft |
| `maxBodyChars` | Max email body characters in the draft prompt: `resolveMaxBodyChars()` reads `AI_EMAIL_MAX_BODY_CHARS` (integer 500..50000, default 8000; invalid → default + warning). When it is unset, the deprecated `AI_MAX_BODY_CHARS` is read instead (one-time deprecation warning, `readMaxBodyCharsEnv`) |
| `classifyMaxBodyChars` | Same for the classification prompt: `resolveClassifyMaxBodyChars()` reads `AI_EMAIL_CLASSIFY_MAX_BODY_CHARS` (same range, default 2000) |
| `maxItemsPerCategory` | Max context items per category |
| `maxCharsPerItem` | Max chars per context item |
| `maxDraftRetries` | Retry attempts on LLM failure |
| `rateLimitMax` / `rateLimitDuration` | Rate limiting for LLM calls |

**Email body in prompts** (`src/pipeline/emailBody.ts`)

Each pipeline job extracts the body once (`resolveEmailBodyText`): the stored `bodyText`; for HTML-only emails, plain text derived from `bodyHtml` with `extractTextFromHtml` (`@moix197/helpers/src/sanitizeHtml`: linear, reads at most 300000 chars / 10000 tags, drops inline-hidden content as a browser would, keeping e.g. MJML columns that reset a cell's `font-size:0`; raw HTML never reaches a prompt); else the 200-char `snippet`. Classification caps it at `classifyMaxBodyChars`, generation at `maxBodyChars` (`truncateBodyText`): longer bodies are cut on a paragraph/line/word break and end with `[Message truncated: only the first N of M characters are shown.]`. The body stays inside the prompt builder's untrusted-content block (marker neutralizing unchanged); `subject` (1000) and `from` (320) are capped too. The contact-details leak check uses the body as the model saw it. Thread-history entries in the context snapshot still use each prior message's snippet (capped by `maxCharsPerItem`). Attachments are not reported to the model: only deduplicated MIME types are stored, which cannot tell attachments from inline images or signature parts.

**LLM spend limits**

| Limit | Where | Behaviour when hit |
|---|---|---|
| Max output tokens / request timeout | `@moix197/ai` (`AI_LLM_MAX_OUTPUT_TOKENS`, `AI_LLM_TIMEOUT_MS`) | Completion truncated / request fails (draft → `failed`) |
| Prompt size per call | `src/pipeline/promptBudget.ts` (`AI_LLM_MAX_INPUT_CHARS`, default 40000 chars, `@moix197/ai`): prompts are measured with the real builders and fitted before any spend, dropping thread history (oldest first), then cutting the body tail down to `BODY_SHARE_BEFORE_CONTEXT_DROP` (60%) of the budget left by the context-free prompt, then context records (last first, the sender's contact last), then the rest of the body tail (the body always gets whatever room the kept context leaves). So a long email no longer evicts the customer's records before its own tail. The number of records to drop is binary-searched (`O(log n)` prompt builds; same choice as dropping one at a time). `requestJsonCompletion` refuses anything larger | Trimmed to fit. If even the fixed prompt (system rules, tone, owner context) is too large: generation → `failed` without consuming the tenant budget; classification throws (job retried) |
| Per-tenant daily LLM requests | `consumeTenantLlmBudget(tenantId)` in `src/llmBudget.ts` (`AI_LLM_TENANT_DAILY_REQUESTS`, default 300 per 24h fixed window via `@moix197/rate-limit`, key `ai-llm-daily:<tenantId>`) | Checked before every LLM call. Classification: draft → `skipped`; generation: draft → `failed` (so it can be regenerated after the window resets). `errorMessage` = `LLM_BUDGET_EXHAUSTED_MESSAGE` |
| Manual regeneration per member | `aiEmailDrafts` `beforeUpdate` `rateLimit` hook (10 per hour per `userTenant._id`) | `/api/update` returns 429; the draft is not touched |

Both limits are `durable` `@moix197/rate-limit` policies: counted in Redis when healthy, otherwise in the app-registered Mongo store (`RateLimitBucket`), never in per-process memory, so they hold on Vercel serverless. Both **fail closed**: if the counter store errors (or none is available) the error propagates, so the pipeline step fails without calling the LLM and the regenerate transition is refused. Disabled with the global `RATE_LIMIT_ENABLED=false`.

**`AiEmailPipelineConfig`** — routing and tone (sourced from `aiEmailConfig.ts`):

| Field | Description |
|---|---|
| `autoDraftIntents` | Intents that proceed to draft generation automatically |
| `skipIntents` | Intents that stop processing after classification |
| `contextCategories` | Per-category context fields to include per intent |
| `contextScopes?` | Per-category sender scope rules, merged over `DEFAULT_CONTEXT_SCOPES` |
| `industryContextScopes?` | The same by industry, merged over both |
| `toneInstructions` | Per-intent tone guidance for draft generation |

---

## Gmail Label Filtering (Phase 4 — Optional)

Configured in `packages/email-integrations/src/config.ts` under `ingestionFilters`:

```typescript
ingestionFilters?: {
    hardExcludeLabels: string[];  // always excluded — default: ["SPAM", "TRASH"]
    softExcludeLabels: string[];  // opt-in exclusions — default: [] (OFF)
}
```

`SPAM` and `TRASH` are hard-excluded by default. `CATEGORY_PROMOTIONS`, `CATEGORY_SOCIAL`, etc. are **not** excluded by default — use `softExcludeLabels` to opt in. When in doubt, process by AI rather than discard at ingestion.

---

## Discarded Mailbox (Layer 2)

Emails that pass Layer 1 ingestion pre-filter but are AI-classified as non-actionable are moved to `mailboxFolder: "discarded"` instead of staying in the main inbox. This happens in two skip paths:

1. **Pre-classifier skip** (`runClassification`) — deterministic match (calendar invite, list headers, noreply sender) with intent in `skipIntents`
2. **skipIntents check** (`runContextBuild`) — LLM-classified intent is in `skipIntents`

Both paths call `updateItemFromDb({ data: { mailboxFolder: "discarded" } })` on the `incomingEmails` record after setting `aiDraftStatus: "skipped"`.

Users can review discarded emails via the `discardedEmails` config — a multi-config single-model view sharing the same `incomingEmails` MongoDB collection with `defaultFilters: { mailboxFolder: "discarded" }`.

The main inbox (`incomingEmails` config) applies `defaultFilters: { mailboxFolder: { $ne: "discarded" } }` enforced via `$and` in the `getData` route — clients cannot bypass this filter. Legacy documents without a `mailboxFolder` field correctly appear in the inbox (`$ne: "discarded"` matches `undefined`).

---

## Discarded Email Cleanup

Physically deletes old discarded emails and their AI drafts on a configurable schedule. Implemented in `src/cleanup/discardedEmailCleanup.ts` and scheduled via BullMQ recurring job `ai-email-cleanup` (configured in `scheduledJobs.ts`).

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `DISCARD_EMAIL_RETENTION_DAYS` | `1` | Days before discarded emails are physically deleted |
| `DISCARD_CLEANUP_BATCH_SIZE` | `100` | Max emails processed per cleanup run |
| `DISCARD_CLEANUP_CRON` | `0 3 * * *` | Cron schedule (overridable) |
| `ENABLE_DISCARD_EMAIL_CLEANUP` | `true` | Toggle on/off |

### Safety Mechanisms

- Only deletes emails whose `aiDraftStatus` is in `PURGEABLE_AI_DRAFT_STATUSES` (`sent`, `rejected`, `skipped`, `failed`: `isAiDraftTerminal` or `isTerminalStatus`) — never an intermediate (active pipeline) status, `ready`/`approved`, or a missing status
- Deletes child drafts before parent email — if any draft deletion fails, parent is skipped (retried next run)
- Processes oldest first (`receivedAt: 1`) for consistent forward progress
- Cross-tenant (system-level job) — uses dedicated index `{ mailboxFolder, aiDraftStatus, receivedAt }`

**Known limitation**: Physical deletion removes the `(tenantId, messageId)` dedup guard. Re-ingestion after deletion could recreate the email — re-ingested emails would be re-classified correctly by the pipeline.

---

## Metadata Fields (added to `IncomingEmail`)

`rawMetadata` now includes three additional fields populated during Gmail normalization:

| Field | Source |
|---|---|
| `contentTypes` | MIME types from all payload parts (deduplicated) |
| `listUnsubscribe` | `List-Unsubscribe` header (RFC 2369) |
| `listId` | `List-Id` header |

These fields feed both the pre-classifier and the LLM hint system. They are pipeline-internal and not shown in config forms.

---

## LLM Hints

When the pre-classifier does not fire but metadata signals are present, hints are passed to the LLM:

| Condition | Hint string |
|---|---|
| `contentTypes` includes `text/calendar` | `has_calendar_attachment` |
| `listUnsubscribe` truthy | `has_unsubscribe_header` |
| `listId` truthy | `from_mailing_list` |
| `from` matches no-reply pattern | `from_noreply_address` |

Hints appear in the classification prompt as `Metadata hints: ...` and inform disambiguation.

---

## Testing

```bash
cd packages/ai-email
npm test
```

Tests live in `src/__tests__/`. All DB dependencies are injected and replaced with `vi.fn()` in tests — no real DB or LLM calls. Tests mock `@moix197/ai/server` instead of `openai` directly.

Key test files:

| File | Covers |
|---|---|
| `preClassifier.test.ts` | All pre-classifier rules, edge cases, priority |
| `pipelineOrchestrator.test.ts` | Pre-classified skip path, LLM path, idempotency, discarded mailbox routing, `validateResponse` called with generic field shape, AI context loading (active/missing/error fallback), `userContext` threading to draft generator |
| `intentClassifier.test.ts` | LLM classification via `@moix197/ai`, `EMAIL_INTENT_DEFINITIONS` passed with descriptions, adapter mapping to `EmailClassificationResult` |
| `draftGenerator.test.ts` | Draft generation via `@moix197/ai`, email context converted to `ContextBlock[]`, `formatContactInfo` strips `_id`/`__v`/`createdAt`/`updatedAt`/`tenantId`, `userContext` threading to `generateResponse` |
| `contextBuilder.test.ts` | Context assembly from DB |
| `contextAllowedFields.test.ts` | Which fields reach the AI provider; stored contexts of older versions |
| `discardedEmailCleanup.test.ts` | Cleanup: no-op when empty, deletes drafts+emails, draft failure skips parent, env var overrides, sort order, purgeable-status guard (no intermediate/missing status) |
| `queueAdapter.test.ts` | BullMQ job enqueue |
| `aiEmailDraftsHooks.test.ts` | AI email draft lifecycle hooks |
