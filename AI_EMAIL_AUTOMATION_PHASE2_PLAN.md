# AI Email Automation — Phase 2 Plan (Intent Classification → AI Draft → Approval → Send)

## Context

Phase 1 (complete) built Gmail integration: OAuth connect, Pub/Sub push notifications, email ingestion into `incomingEmails` collection. Phase 2 adds the AI layer: classify incoming emails by intent, build structured business context, generate draft replies via LLM, validate against policies, and present an approval UI where owners/admins review, edit, and send responses through Gmail.

The `IncomingEmail` model already has a reserved `aiDraftStatus` field (currently `Mixed, default: null`) for exactly this purpose.

---

## Architecture

**Pipeline flow (all queue-based):**
```
Email ingested (Phase 1)
  → AI_CLASSIFY job → intent + confidence
  → AI_BUILD_CONTEXT job → structured business data
  → AI_GENERATE_DRAFT job → draft reply + summary + suggested actions
  → AI_VALIDATE job → policy checks
  → Draft ready for human review (dashboard)
  → Human approves/edits → AI_SEND_REPLY job → Gmail API send
```

**Key design decisions:**

1. **New `packages/ai-email/` package** — AI pipeline is conceptually distinct from Gmail ingestion. Follows same pattern as `@moix197/email-integrations` vs `@moix197/mailer`.

2. **Separate `AiEmailDraft` model** (not extending `incomingEmails`) — Draft data is structurally different (reply text, confidence, suggested actions, audit log, editor state). Linked by `incomingEmailId`. The `aiDraftStatus` field on `IncomingEmail` becomes a denormalized status enum for efficient inbox filtering.

3. **New `AI_PIPELINE` queue** — Different concurrency (2, LLM calls are slow/expensive), different retry strategy (longer backoff), different failure modes. Independent monitoring and scaling.

4. **Config-driven context categories** — An `aiEmailConfig` configuration defines which categories the AI can query per intent, per industry. This lives in the app's config layer (not hardcoded in the package). The context builder reads this config at runtime. See "AI Email Config" section below.

5. **Thread history from DB first, Gmail fallback** — Already-ingested thread messages are in `incomingEmails` (same `threadId`). Only fetch from Gmail API if needed.

6. **DeepSeek as first LLM provider, provider-agnostic interface** — `LLMProvider` interface + factory pattern. DeepSeek implementation first (cheapest). Built with future provider-agnosticism in mind: the interface supports swapping to OpenAI/Anthropic later, and the architecture is designed so tenants can eventually bring their own API keys (tenant-level config in a future phase).

7. **Replies sent via Gmail API** (not AWS SES) — Must appear in the same Gmail thread with proper `In-Reply-To`/`References` headers, sent FROM the business's Gmail address.

8. **Config-driven approval UI** — New `aiEmailDrafts` dashboard category using standard dashboard list + read views. Consistent with existing UI patterns.

9. **Auto-classify, config-driven draft generation** — Every ingested email is automatically classified (cheap). Whether the pipeline continues to draft generation is controlled by the `aiEmailConfig` — configurable per intent (e.g., auto-draft for `support_request`, skip for `spam`/`internal`, require manual trigger for `unknown`).

---

## AI Email Config (App-Level Configuration)

**File:** `apps/base-app/src/data/config/aiEmailConfig.ts`

This config controls AI pipeline behavior per industry. NOT a dashboard category — a runtime configuration read by the pipeline.

```typescript
const aiEmailConfig = {
  // Which intents auto-continue to draft generation (vs require manual trigger)
  autoDraftIntents: ["support_request", "scheduling_request", "information_request", "payment_inquiry"],
  // Which intents are auto-skipped (no draft, no manual option)
  skipIntents: ["spam", "internal"],
  // Intent → categories mapping per industry (what data the AI can access)
  contextCategories: {
    weddings: {
      support_request: ["contacts", "weddings", "videography_projects", "tasks", "applied_deliverables"],
      scheduling_request: ["contacts", "weddings", "tasks"],
      information_request: ["contacts", "weddings", "videography_projects"],
      payment_inquiry: ["contacts", "payments", "invoices", "transactions"],
      unknown: ["contacts"],
    },
    gyms: {
      support_request: ["contacts", "memberships", "tasks"],
      scheduling_request: ["contacts", "memberships"],
      information_request: ["contacts", "memberships"],
      payment_inquiry: ["contacts", "payments", "invoices", "transactions"],
      unknown: ["contacts"],
    },
  },
  // Tone instructions per industry
  toneInstructions: {
    weddings: "Professional, warm, and personal. You are helping couples plan their wedding.",
    gyms: "Friendly, motivating, and casual. You are helping gym members stay on track.",
  },
  // Policy thresholds
  confidenceThreshold: 0.7,  // Can be overridden by AI_CONFIDENCE_THRESHOLD env var
  maxDraftRetries: 2,
};
```

This pattern means:
- Adding categories for a new industry = add an entry to `contextCategories`
- Changing what data the AI sees = edit the config arrays
- Enabling auto-draft for new intents = add to `autoDraftIntents`
- No code changes needed for these adjustments

---

## New Status Types (`packages/helpers/src/types/statusTypes.ts`)

```typescript
export const AiDraftStatusValues = [
  "pending",           // Queued for classification
  "classifying",       // Intent classification in progress
  "classified",        // Intent classified, awaiting manual draft trigger (for non-auto intents)
  "building_context",  // Context builder running
  "generating",        // LLM draft generation in progress
  "validating",        // Policy validation running
  "ready",             // Draft ready for human review
  "approved",          // Human approved, sending
  "sent",              // Reply sent via Gmail
  "rejected",          // Human rejected draft
  "failed",            // Pipeline error
  "skipped",           // Classified as spam/internal — no draft needed
] as const;
export type AiDraftStatus = (typeof AiDraftStatusValues)[number];

export const AiIntentValues = [
  "support_request", "scheduling_request", "information_request",
  "payment_inquiry", "spam", "internal", "unknown",
] as const;
export type AiIntent = (typeof AiIntentValues)[number];

// Helpers
export const isAiDraftReady = (s: AiDraftStatus) => s === "ready";
export const isAiDraftTerminal = (s: AiDraftStatus) =>
  ["sent", "rejected", "failed", "skipped"].includes(s);
export const isSkippableIntent = (i: AiIntent) =>
  ["spam", "internal"].includes(i);
```

---

## New Model: `AiEmailDraft`

**File:** `apps/base-app/src/data/models/AiEmailDraft.model.ts`

```
tenantId            ObjectId, ref Tenant, required, indexed
incomingEmailId     ObjectId, ref IncomingEmail, required
integrationId       ObjectId, ref EmailIntegration, required
threadId            String (copied for query convenience)

// Classification
intent              String, enum AiIntentValues
intentConfidence    Number (0-1)

// Context
contextSnapshot     Mixed (structured business context frozen at generation time)

// Draft
draftReply          String (AI-generated plain text)
draftReplyHtml      String (AI-generated HTML)
editedReply         String (human-edited, null until edited)
editedReplyHtml     String
summary             String (AI-generated email summary)
confidenceScore     Number (0-1, overall draft confidence)
suggestedActions    [{ type, category, data, executed, executedAt }]

// Status & Policy
status              String, enum AiDraftStatusValues, default "pending"
policyViolations    [{ rule, severity, message }]

// Audit
auditLog            [{ action, actor, timestamp, details }]

// LLM metadata
llmProvider         String
llmModel            String
llmTokensUsed       { prompt, completion, total }

// Approval & Send
approvedBy          ObjectId, ref UserTenant
approvedAt          Date
sentAt              Date
sentMessageId       String (Gmail message ID of sent reply)

// Error handling
errorMessage        String
retryCount          Number, default 0
```

**Indexes:**
- `{ tenantId: 1, incomingEmailId: 1 }` unique
- `{ tenantId: 1, status: 1, createdAt: -1 }`
- `{ tenantId: 1, intent: 1 }`

---

## Modified Model: `IncomingEmail`

Change `aiDraftStatus` from `Schema.Types.Mixed` to proper enum:
```typescript
aiDraftStatus: {
  type: String,
  enum: [...AiDraftStatusValues, null],
  default: null,
}
```
Add index: `{ tenantId: 1, aiDraftStatus: 1 }`

---

## New Queue

Add to `QUEUE_NAMES` in `packages/queue/src/config.ts`:
```typescript
AI_PIPELINE: "ai_pipeline"
```

**Job data** (`packages/queue/src/types.ts`):
```typescript
export interface AiPipelineJobData extends BaseJobData {
  type: "AI_CLASSIFY" | "AI_BUILD_CONTEXT" | "AI_GENERATE_DRAFT" | "AI_VALIDATE" | "AI_SEND_REPLY";
  incomingEmailId: string;
  draftId?: string;
}
```

Concurrency: 2. Backoff: exponential, 10s base. Max attempts: 2.

---

## Package Structure: `packages/ai-email/`

```
package.json
index.ts                              <- Client-safe type exports only
server.ts                             <- Server-only exports
src/
  config.ts                           <- setAiEmailConfig() / getAiEmailConfig() singleton
  types.ts                            <- AiEmailConfig, LLMProvider interface, ContextData, DraftResult
  llm/
    provider.ts                       <- LLMProvider interface + TokenUsage type
    openaiCompatible.ts               <- OpenAI-compatible impl (DeepSeek, OpenAI via baseURL)
    factory.ts                        <- createLLMProvider(config) factory
  pipeline/
    intentClassifier.ts               <- classifyIntent(email) -> { intent, confidence }
    contextBuilder.ts                 <- buildContext(email, intent, tenantId, deps) -> ContextData
    draftGenerator.ts                 <- generateDraft(email, context, thread, tone) -> DraftResult
    policyValidator.ts                <- validateDraft(draft, tenant) -> PolicyResult
    pipelineOrchestrator.ts           <- runClassification, runContextBuild, runDraftGeneration, runValidation
  actions/
    actionExecutor.ts                 <- executeActions(suggestedActions, tenantId, deps)
    replyMailer.ts                    <- sendReplyViaGmail(draft, integration) -> Gmail API send
  prompts/
    classificationPrompt.ts           <- System/user prompt templates for classification
    draftPrompt.ts                    <- System/user prompt templates for draft generation
  workers/
    aiPipelineWorker.ts               <- BullMQ worker dispatching AI_CLASSIFY -> AI_SEND_REPLY
  queueAdapter.ts                     <- enqueueAiClassify(), enqueueAiSendReply(), etc.
  __tests__/
    intentClassifier.test.ts
    contextBuilder.test.ts
    draftGenerator.test.ts
    policyValidator.test.ts
    pipelineOrchestrator.test.ts
    replyMailer.test.ts
    actionExecutor.test.ts
```

---

## API Routes

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/ai-email/drafts/[id]/approve` | Approve (optionally with edits), trigger send |
| POST | `/api/ai-email/drafts/[id]/reject` | Reject draft |
| POST | `/api/ai-email/drafts/[id]/regenerate` | Re-run pipeline from draft generation |
| GET | `/api/ai-email/drafts/[id]/thread` | Get thread context (original email + history + draft) |

---

## RBAC Additions (`apps/base-app/src/data/roles/registry.ts`)

- `weddings.owner`: `"aiEmailDrafts:*"`
- `weddings.admin`: `"aiEmailDrafts:read"`, `"aiEmailDrafts:update"`
- `gyms.owner`: `"aiEmailDrafts:*"`

---

## Environment Variables

```
AI_LLM_PROVIDER=deepseek                      # "deepseek" | "openai" | "anthropic" (future)
AI_LLM_CLASSIFICATION_MODEL=deepseek-chat      # Cheap model for intent classification
AI_LLM_DRAFT_MODEL=deepseek-chat               # Model for draft generation (same for now, can split later)
AI_LLM_API_KEY=sk-...                          # Provider API key (DeepSeek API key)
AI_LLM_BASE_URL=https://api.deepseek.com       # Optional: override API base URL
AI_CONFIDENCE_THRESHOLD=0.7
AI_MAX_DRAFT_RETRIES=2
```

Note: DeepSeek uses an OpenAI-compatible API, so the `openai` npm package works with `baseURL` override. This means the same `LLMProvider` implementation covers both OpenAI and DeepSeek — just different `baseURL` and `apiKey`.

---

## Complete File Map

### New files
```
packages/ai-email/package.json
packages/ai-email/index.ts
packages/ai-email/server.ts
packages/ai-email/tsconfig.json
packages/ai-email/src/config.ts
packages/ai-email/src/types.ts
packages/ai-email/src/llm/provider.ts
packages/ai-email/src/llm/openaiCompatible.ts
packages/ai-email/src/llm/factory.ts
packages/ai-email/src/pipeline/intentClassifier.ts
packages/ai-email/src/pipeline/contextBuilder.ts
packages/ai-email/src/pipeline/draftGenerator.ts
packages/ai-email/src/pipeline/policyValidator.ts
packages/ai-email/src/pipeline/pipelineOrchestrator.ts
packages/ai-email/src/actions/actionExecutor.ts
packages/ai-email/src/actions/replyMailer.ts
packages/ai-email/src/prompts/classificationPrompt.ts
packages/ai-email/src/prompts/draftPrompt.ts
packages/ai-email/src/workers/aiPipelineWorker.ts
packages/ai-email/src/queueAdapter.ts
apps/base-app/src/data/models/AiEmailDraft.model.ts
apps/base-app/src/data/config/aiEmailDrafts.ts
apps/base-app/src/data/config/aiEmailConfig.ts
apps/base-app/src/config/setupAiEmail.ts
apps/base-app/src/app/api/ai-email/drafts/[id]/approve/route.ts
apps/base-app/src/app/api/ai-email/drafts/[id]/reject/route.ts
apps/base-app/src/app/api/ai-email/drafts/[id]/regenerate/route.ts
apps/base-app/src/app/api/ai-email/drafts/[id]/thread/route.ts
```

### Files to modify

| File | Change |
|------|--------|
| `packages/helpers/src/types/statusTypes.ts` | Add `AiDraftStatus`, `AiIntent` types + helpers |
| `packages/queue/src/types.ts` | Add `AiPipelineJobData`, extend `JobData` union |
| `packages/queue/src/config.ts` | Add `AI_PIPELINE: "ai_pipeline"` to `QUEUE_NAMES` |
| `apps/base-app/src/data/models/IncomingEmail.model.ts` | Change `aiDraftStatus` to enum String, add index |
| `apps/base-app/src/data/models/models.ts` | Register `AiEmailDraft` model |
| `apps/base-app/src/data/config/configs.ts` | Register `aiEmailDrafts` in `basicConfigs` + `dashboardConfig.common` |
| `apps/base-app/src/data/roles/registry.ts` | Add `aiEmailDrafts` permissions |
| `apps/base-app/src/config/setupWorkers.ts` | Call `initializeAiPipelineWorker()` |
| `apps/base-app/src/instrumentation.ts` | Call `setupAiEmail()` |
| `apps/base-app/package.json` | Add `"@moix197/ai-email": "*"` |
| `packages/email-integrations/src/workers/emailIngestWorker.ts` | After ingestion, enqueue `AI_CLASSIFY` job |

---

## Build Sessions

### Session 1 — Foundation: Types, Queue, Package Scaffold
**Goal:** New types compile. AI queue exists. Package skeleton ready.

**Changes:**
- `packages/helpers/src/types/statusTypes.ts` — add `AiDraftStatus`, `AiIntent` + helpers
- `packages/queue/src/types.ts` — add `AiPipelineJobData`, extend `JobData` union
- `packages/queue/src/config.ts` — add `AI_PIPELINE` to `QUEUE_NAMES`
- Create `packages/ai-email/` scaffold: `package.json`, `index.ts`, `server.ts`, `tsconfig.json`
- Create `src/config.ts` (singleton), `src/types.ts` (interfaces)

**Verify:** `turbo build --filter=@moix197/helpers --filter=@moix197/queue --filter=@moix197/ai-email`

---

### Session 2 — Model + Config + RBAC
**Goal:** `AiEmailDraft` model, config category, and permissions wired.

**Changes:**
- Create `AiEmailDraft.model.ts` with all fields and indexes
- Modify `IncomingEmail.model.ts` — change `aiDraftStatus` to enum, add index
- Register model in `models.ts`
- Create `aiEmailDrafts.ts` config
- Register in `configs.ts` (`basicConfigs` + `dashboardConfig.common`)
- Add RBAC permissions in `registry.ts`

**Verify:** Dev server starts. Owner sees "AI Email Drafts" in dashboard.

---

### Session 3 — LLM Provider Abstraction
**Goal:** Provider-agnostic LLM interface with DeepSeek implementation.

**Changes:**
- Create `src/llm/provider.ts` — `LLMProvider` interface with `classify()` and `generate()` methods + `TokenUsage` type
- Create `src/llm/openaiCompatible.ts` — OpenAI-compatible implementation (works for both DeepSeek and OpenAI via `baseURL` override). Uses `openai` npm package.
- Create `src/llm/factory.ts` — `createLLMProvider(config)` factory. For `"deepseek"` and `"openai"`, returns `OpenAICompatibleProvider` with appropriate `baseURL`. Designed so adding Anthropic later = new file + factory case.
- Create `src/prompts/classificationPrompt.ts` and `draftPrompt.ts`

**Verify:** Unit test: factory creates provider for `"deepseek"`. Prompts render with test data.

---

### Session 4 — Intent Classifier + Context Builder
**Goal:** First two pipeline stages work independently.

**Changes:**
- Create `src/pipeline/intentClassifier.ts` — Uses cheap LLM model, returns `{ intent, confidence }`
- Create `apps/base-app/src/data/config/aiEmailConfig.ts` — Config-driven intent->categories mapping per industry, auto-draft intents, skip intents, tone instructions
- Create `src/pipeline/contextBuilder.ts`:
  - Reads `aiEmailConfig.contextCategories[industry][intent]` to determine which categories to query
  - Finds contact by sender email, fetches related recent items (last 5)
  - Assembles thread history from `incomingEmails` with same `threadId`
  - Returns minimal `ContextData`

**Verify:** Unit tests with DI mocks. Classifier returns valid enum. Context builder queries only categories defined in aiEmailConfig for the tenant's industry.

---

### Session 5 — Draft Generator + Policy Validator
**Goal:** Complete pipeline logic (no queue wiring yet).

**Changes:**
- Create `src/pipeline/draftGenerator.ts`:
  - Builds prompt: business name, tone, context, thread history
  - Calls `provider.generate()`
  - Parses response: `{ draftReply, summary, suggestedActions[], confidenceScore }`
  - Tone per industry from `aiEmailConfig.toneInstructions`
- Create `src/pipeline/policyValidator.ts`:
  - Checks: confidence threshold, banned phrases, unsafe actions, draft length, PII leakage
  - Returns: `{ valid, violations[] }`

**Verify:** Unit tests. Generator produces valid shape. Validator catches violations.

---

### Session 6 — Pipeline Orchestrator + Worker + Queue Adapter
**Goal:** End-to-end pipeline runs via queue jobs.

**Changes:**
- Create `src/pipeline/pipelineOrchestrator.ts` — 4 step functions, each updates status atomically + logs to auditLog
- Create `src/workers/aiPipelineWorker.ts` — dispatches by `job.data.type`
- Create `src/queueAdapter.ts` — enqueue helpers for each step
- Create `apps/base-app/src/config/setupAiEmail.ts` — reads env vars, calls `setAiEmailConfig()`
- Modify `apps/base-app/src/instrumentation.ts` — call `setupAiEmail()`
- Modify `apps/base-app/src/config/setupWorkers.ts` — call `initializeAiPipelineWorker()`
- Add `"@moix197/ai-email": "*"` to `apps/base-app/package.json`

**Verify:** Manual test: insert email, enqueue `AI_CLASSIFY`, watch it flow through all stages -> `AiEmailDraft` with `status: "ready"`.

---

### Session 7 — Ingest-to-AI Handoff
**Goal:** Automatic pipeline trigger on email ingestion.

**Changes:**
- Modify `emailIngestWorker.ts` — after successful `addItemToDb`, enqueue `AI_CLASSIFY` job to `AI_PIPELINE` queue (direct `QueueManager.addJob` call to avoid cross-package circular dep)
- Set `aiDraftStatus: "pending"` on the ingested email

**Verify:** Send email to connected Gmail -> ingested -> AI pipeline runs automatically -> draft appears with `status: "ready"`.

---

### Session 8 — Gmail Reply Sender
**Goal:** Send replies through Gmail API (thread continuity).

**Changes:**
- Create `src/actions/replyMailer.ts`:
  - Builds RFC 2822 message with `In-Reply-To` and `References` headers
  - Base64url encodes, calls `gmail.users.messages.send()`
  - Handles token refresh via existing `refreshAccessToken`
- Wire `AI_SEND_REPLY` job type in worker
- Update draft: `approved -> sent`, record `sentAt` + `sentMessageId`

**Verify:** Approve a draft -> reply sent -> appears in Gmail thread -> draft status = `sent`.

---

### Session 9 — Approval API Routes
**Goal:** HTTP endpoints for the approval UI.

**Changes:**
- `/approve` — accepts optional `editedReply`, sets `approvedBy`/`approvedAt`, enqueues `AI_SEND_REPLY`, audit log
- `/reject` — sets status `rejected`, optional reason, audit log
- `/regenerate` — resets to `building_context`, increments `retryCount`, re-enqueues pipeline step
- `/thread` (GET) — returns original email + thread history + draft data

All routes use `requireUserWithRole` with `aiEmailDrafts:update` (or `read` for GET).

**Verify:** API calls with valid auth work. Approve triggers send. Reject updates status.

---

### Session 10 — Action Executor
**Goal:** Execute suggested actions after approval.

**Changes:**
- Create `src/actions/actionExecutor.ts`:
  - Iterates approved suggested actions
  - v1 supported: `create_contact`, `create_task`
  - Uses `addItemToDb` with proper `tenantId`
  - Marks `executed: true`, logs to audit
- Wire into approve route: execute actions after enqueuing send

**Verify:** Approve draft with `create_contact` -> contact created -> action marked executed.

---

### Session 11 — Tests
**Goal:** Comprehensive unit test coverage.

| Test file | Coverage |
|-----------|----------|
| `intentClassifier.test.ts` | Valid intents, confidence, malformed LLM response, spam detection |
| `contextBuilder.test.ts` | Categories per intent, industry filtering, contact lookup, thread history, empty context |
| `draftGenerator.test.ts` | Valid shape, tone injection, thread context, token counting, malformed response |
| `policyValidator.test.ts` | Banned phrases, confidence threshold, unsafe actions, PII, clean pass |
| `pipelineOrchestrator.test.ts` | Full flow, spam skip, error per stage, status transitions, audit log, idempotency |
| `replyMailer.test.ts` | RFC 2822 format, In-Reply-To headers, token refresh, send failure |
| `actionExecutor.test.ts` | Supported actions, unsupported skipped, partial failure, idempotency |

**Verify:** `vitest run packages/ai-email` — all green.

---

### Session 12 — Env Vars & Documentation
**Goal:** Complete wiring, docs.

**Changes:**
- Update `.env.example` with AI env vars
- Create `packages/ai-email/README.md`
- Update `CLAUDE.md` with new package, queue, categories

---

## Key Implementation Details

**Idempotency:** Unique index `{ tenantId, incomingEmailId }` prevents duplicate drafts. Orchestrator checks current status before proceeding — if draft already past current stage, it's a no-op.

**Error handling:** Each step catches errors -> updates status to `failed` + `errorMessage` -> logs to `auditLog` -> does NOT enqueue next step. BullMQ retries handle transient LLM failures. After max retries, draft stays `failed` for manual inspection.

**Cost control:** Spam/internal classified by cheap model -> immediately `skipped` (from `aiEmailConfig.skipIntents`). Intents not in `autoDraftIntents` stop after classification and wait for manual trigger. Classification prompt uses only subject + snippet + from (not full body). Context builder sends minimal structured data, not raw DB docs.

**Config-driven pipeline flow:** After classification, the orchestrator checks `aiEmailConfig`:
- Intent in `skipIntents` -> status = `skipped`, pipeline stops
- Intent in `autoDraftIntents` -> auto-continues to context build -> draft -> validate -> ready
- Intent not in either (e.g., `unknown`) -> status = `classified`, waits for manual "Generate Draft" trigger via API

**Audit trail:** Every state change appends to `auditLog[]` with actor (system/userTenantId), action, timestamp, details.

**Context minimization:** Context builder extracts only: contact name/email, last 3-5 relevant items (title/status/date), thread history (last 5 messages, truncated to 500 chars each).

**Gmail reply threading:** `In-Reply-To: <original-Message-ID>`, `References: <original-Message-ID>`, `Subject: Re: <original-subject>`, `threadId` in Gmail API call.

**Handoff pattern (no circular dep):** The ingest worker enqueues to `AI_PIPELINE` via direct `QueueManager.addJob(QUEUE_NAMES.AI_PIPELINE, ...)` — no import of `@moix197/ai-email` needed. The AI pipeline queue name is defined in `@moix197/queue` which both packages already depend on.

---

## Verification (End-to-End)

1. Connect Gmail (Phase 1) -> send test email to connected address
2. Email ingested -> `aiDraftStatus: "pending"` on `IncomingEmail`
3. Classification runs -> intent detected (e.g., `support_request`)
4. Context built -> relevant business data assembled
5. Draft generated -> `AiEmailDraft` with `status: "ready"`
6. Dashboard shows draft in "AI Email Drafts" list
7. Open draft -> see original email, AI summary, draft reply, suggested actions
8. Edit reply -> approve -> `AI_SEND_REPLY` job fires
9. Reply appears in Gmail thread
10. Suggested actions executed (e.g., contact created)
11. Audit log shows full pipeline history
