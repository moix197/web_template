# Calendar Integration Plan (Provider-Agnostic) — v3

## Context

The platform already generates AI email draft replies via a 5-stage BullMQ pipeline. This plan adds **AI-suggested calendar events** extracted from email content (e.g., "let's schedule a call Tuesday"). The AI suggests, the user always approves/edits/rejects before anything touches the calendar. The user is the gatekeeper.

**Provider-agnostic design**: Just like `email-integrations` has `providers/gmail/` ready for future providers, the calendar integration uses a **generic `CalendarProvider` interface** with Google Calendar as the first implementation. The CalendarSuggestion model, AI prompt, worker, and config are all provider-agnostic — only the provider implementation knows about Google APIs.

**Important context**: Emails classified as `"calendar_invite"` are already in `skipIntents` (`aiEmailConfig.ts` line 38) — no draft is generated for them. Calendar suggestions are only extracted from emails that aren't calendar invites themselves (e.g., "let's meet Tuesday" in a normal conversation email).

---

## Architecture Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Where to put Calendar API code | Extend `@moix197/email-integrations` with a provider-agnostic calendar layer | Same package already manages OAuth tokens + provider pattern. Add `calendar/types.ts` (generic interface) + `providers/google-calendar/` (first impl) |
| OAuth scope strategy | Add `calendar.events` to existing `GMAIL_SCOPES` array | `prompt: "consent"` already forces re-consent on reconnect. Derive calendar scope status from the existing `scopes` array on `EmailIntegration` — no new boolean field |
| Calendar provider identifier | `"google"` (not `"gmail"`) | Gmail is the email provider; Google Calendar is a separate service. Using `"gmail"` for calendar is misleading. `CalendarProviderType = "google"` maps to `GoogleCalendarProvider` |
| Calendar suggestion storage | New `calendarSuggestions` config category + model | Independent approval lifecycle, 1-to-many with drafts, follows existing patterns. Model stores `provider` enum field for future multi-provider support |
| AI prompt changes | Extend generation prompt JSON schema with optional `calendarSuggestions` array | Backwards compatible (empty array if no event implied). Output is provider-agnostic. **Inject today's date + user-provided timezone** into prompt context for relative date resolution |
| Approval flow | Independent from email draft, with scope check in `beforeUpdate` | User can approve reply without calendar event and vice versa. Scope is validated before allowing `pending → approved` — user gets an immediate actionable error, not a delayed failure |
| Worker job | New `AI_CALENDAR_CREATE_EVENT` type on existing `AI_PIPELINE` queue | Reuses tenant fairness, retry, backoff infrastructure. Follows `AI_` prefix convention. Worker resolves provider at runtime. Uses Google's `requestId` for idempotent event creation |
| User-edited fields | Single `userEdits` subdocument (including `timeZone`) | Cleaner schema, easier validation, `suggestion.userEdits?.summary ?? suggestion.summary` pattern |
| State machine enforcement | `beforeUpdate` hook validates allowed transitions + scope check | Prevents skipping approval by PATCHing directly to `created`. Scope check happens eagerly, not in the worker |
| Cleanup strategy | `resolvedAt` field + TTL index (not on `createdAt`) | MongoDB TTL applies to ALL docs with the indexed field. Using `resolvedAt` (set only on terminal states) ensures only completed suggestions are cleaned up |
| Draft ↔ suggestions link | `related` config section on `aiEmailDrafts` | No denormalized `hasCalendarSuggestions` boolean needed — the `related` section fetches linked suggestions at display time, avoiding boolean sync issues |
| Retry semantics | `failed → pending` (not `failed → approved`) | Intentional — returning to `pending` lets the user review and edit the suggestion (e.g., fix dates, attendees) before re-approving. The extra approval step is deliberate UX friction that prevents blindly retrying a suggestion the user hasn't reviewed |
| Orphaned `creating` recovery | `claimedAt` field + BullMQ job timeout | If a worker crashes after claiming (`approved → creating`) but before completing, the document would be stuck forever. `claimedAt` + a scheduled cleanup job moves stale `creating` docs to `failed` after a timeout |
| Calendar scope constant | Centralized in `email-integrations/src/calendar/constants.ts` | The scope string `calendar.events` must not be inlined in multiple places — single source of truth prevents drift |
| Token refresh concurrency | Accept occasional `invalid_grant` + retry | Two concurrent jobs for the same integration may race on token refresh. At v1 volume this is acceptable — the `failed → pending` retry path handles it. Revisit with Redis lock if concurrency increases |
| Async completion notification | Notify user via `@moix197/notifications` when `creating → created` | The worker runs asynchronously — user may have navigated away. A notification closes the feedback loop |

---

## Phase 0: Status Types + RBAC Setup

### 0a. Add CalendarSuggestionStatus to statusTypes.ts

**File:** `packages/helpers/src/types/statusTypes.ts`

Add new status type (follows existing patterns like `EmailIngestionStatus`):

```typescript
// =============================================
// CALENDAR SUGGESTION STATUS
// For AI-suggested calendar events approval workflow
// pending → approved → creating → created (success) | failed
// pending → rejected (terminal)
// approved → failed (scope/validation failure caught early)
// failed → pending (retry)
// =============================================
export const CalendarSuggestionStatusValues = [
    "pending",
    "approved",
    "rejected",
    "creating",
    "created",
    "failed",
] as const;
export type CalendarSuggestionStatus = (typeof CalendarSuggestionStatusValues)[number];

// State machine: valid transitions
export const CALENDAR_SUGGESTION_TRANSITIONS: Record<CalendarSuggestionStatus, CalendarSuggestionStatus[]> = {
    pending: ["approved", "rejected"],
    approved: ["creating", "failed"],  // failed = scope/validation caught in worker pre-flight
    rejected: [],                      // terminal
    creating: ["created", "failed"],   // worker only
    created: [],                       // terminal
    failed: ["pending"],               // retry
};

/** Check if calendar suggestion is awaiting user action */
export const isCalendarSuggestionPending = (s: CalendarSuggestionStatus): boolean => s === "pending";

/** Check if calendar suggestion reached a final state */
export const isCalendarSuggestionTerminal = (s: CalendarSuggestionStatus): boolean =>
    ["rejected", "created"].includes(s);
```

Also update the universal helper functions:
- Add `"approved"`, `"created"` to `isActiveStatus`
- Add `"creating"` to `isPendingStatus`
- Add `"rejected"` to `isTerminalStatus`

### 0b. Add calendar scope constant

**New file:** `packages/email-integrations/src/calendar/constants.ts`

```typescript
/** Centralized calendar scope string — single source of truth. Never inline this string elsewhere. */
export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
```

Export from `packages/email-integrations/server.ts`. All scope checks (`hasCalendarScope`, `GMAIL_SCOPES` array) must import and use this constant.

### 0c. Add `hasCalendarScope` helper

**File:** `packages/helpers/src/utils/calendarHelpers.ts` (new)

```typescript
import { GOOGLE_CALENDAR_SCOPE } from "@moix197/email-integrations/server";

/** Check if an integration's scopes array includes calendar access */
export const hasCalendarScope = (scopes: string[]): boolean =>
    scopes.some(s => s.includes("calendar.events"));
```

Export from `packages/helpers/src/index.ts`.

> **Note**: The helper uses `s.includes("calendar.events")` (substring match) rather than importing the constant directly, keeping `@moix197/helpers` free of the `email-integrations` dependency. The constant in `email-integrations` is the authoritative definition; the helper is a lightweight consumer.

This replaces the `calendarScopeGranted` boolean proposed in the original plan. Calendar scope status is derived from the existing `scopes` array on `EmailIntegration` — no new model field needed.

### 0d. Define RBAC permissions for calendarSuggestions

Before writing the config, define permissions in the roles registry for the `calendarSuggestions` category:
- `calendarSuggestions:read` — owner, admin roles
- `calendarSuggestions:update` — owner, admin roles (for approve/reject)
- **No `calendarSuggestions:create`** — only the pipeline creates suggestions
- **No `calendarSuggestions:delete`** — suggestions are rejected, not deleted
- Verify no `fieldPermissions` entry blocks the `status` field update needed for approval

### Phase 0 — Verification

- [ ] `CalendarSuggestionStatusValues` exists in `statusTypes.ts` with all 6 values
- [ ] `CALENDAR_SUGGESTION_TRANSITIONS` state machine is exported and covers all states, including `approved → failed`
- [ ] Helper functions (`isCalendarSuggestionPending`, `isCalendarSuggestionTerminal`) are exported
- [ ] `GOOGLE_CALENDAR_SCOPE` constant exported from `@moix197/email-integrations/server`
- [ ] `hasCalendarScope` helper exported from `@moix197/helpers`
- [ ] Universal helpers updated (`isActiveStatus`, `isPendingStatus`, `isTerminalStatus`)
- [ ] Run `vitest run packages/helpers` — existing tests still pass (no regressions from universal helper changes)
- [ ] RBAC permissions registered: `calendarSuggestions:read`, `calendarSuggestions:update`
- [ ] `get_rbac` MCP tool confirms permissions are visible

---

## Phase 1: Calendar Provider Abstraction + Google Calendar Implementation

### 1a. Define provider-agnostic calendar interface

**New file:** `packages/email-integrations/src/calendar/types.ts`
```typescript
/** Known calendar provider identifiers — used as enum constraint on model */
export type CalendarProviderType = "google"; // extend union as providers are added

/** Provider-agnostic calendar event input */
export interface CalendarEventInput {
    summary: string;
    description?: string;
    startDateTime: string;  // ISO 8601
    endDateTime: string;    // ISO 8601
    attendees?: string[];   // email addresses
    location?: string;
    timeZone: string;       // REQUIRED — never default to UTC silently
}

/** Provider-agnostic result after event creation */
export interface CalendarEventResult {
    eventId: string;
    eventLink: string;
}

/** Interface every calendar provider must implement */
export interface CalendarProvider {
    createEvent(
        tokens: OAuthTokens,
        event: CalendarEventInput,
        idempotencyKey: string  // prevents duplicate events on retry
    ): Promise<CalendarEventResult>;
}
```

**New file:** `packages/email-integrations/src/calendar/resolveCalendarProvider.ts`
- `resolveCalendarProvider(provider: CalendarProviderType): CalendarProvider` — typed enum, not plain string
- For now only handles `"google"` → `GoogleCalendarProvider`
- Throws clear error for unsupported providers (easy to extend later)

### 1b. Add calendar scope to Gmail OAuth

**File:** `packages/email-integrations/src/providers/gmail/oauth.ts` (line 7-10)
- Import `GOOGLE_CALENDAR_SCOPE` from `../calendar/constants.ts` and add it to `GMAIL_SCOPES` — do NOT inline the scope string
- New/reconnecting users get calendar access automatically
- **Product note**: This means all new Gmail connections are asked for calendar access by default. This is intentional — calendar events are a core feature. If opt-in is ever needed, gate it behind a tenant-level flag

### 1c. Update OAuth callback to persist granted scopes

**File:** `apps/base-app/src/app/api/email/callback/gmail/route.ts`
- After `exchangeCodeForTokens`, persist the actual granted scopes to the `scopes` array field on the `EmailIntegration` document
- **Important**: This must run on every reconnect, not just initial connection — handle the case where a user deselects the calendar scope during Google's consent screen (the `scopes` array reflects exactly what was granted)
- **Replace, don't append**: The stored `scopes` array must be fully replaced with the callback response scopes on every reconnect — appending would retain revoked scopes
- No new boolean field — `hasCalendarScope(integration.scopes)` is used wherever scope checking is needed

### 1d. Implement Google Calendar provider

**New file:** `packages/email-integrations/src/providers/google-calendar/googleCalendarProvider.ts`
- Implements `CalendarProvider` interface
- `createEvent(tokens, event, idempotencyKey)`:
  - Builds `google.calendar({ version: "v3" })` using `buildGmailOAuth2Client()`
  - Calls `calendar.events.insert()` with the `idempotencyKey` as the request's `requestId` param (prevents duplicate events on BullMQ retry)
  - **Handle both 200 and 201 responses**: On retry, Google returns `200 OK` with the previously created event (idempotent). The provider must treat both as success and extract `eventId` + `eventLink` from either response
  - Maps `CalendarEventInput` → Google API format, maps response → `CalendarEventResult`

**New file:** `packages/email-integrations/src/providers/google-calendar/index.ts`
- Re-exports `GoogleCalendarProvider`

### 1e. Export from package

**File:** `packages/email-integrations/server.ts`
- Export calendar types: `CalendarEventInput`, `CalendarEventResult`, `CalendarProvider`, `CalendarProviderType`
- Export `resolveCalendarProvider`

### Phase 1 — Testing

**New test file:** `packages/email-integrations/src/__tests__/googleCalendarProvider.test.ts`
- Happy path (201) — mock `google.calendar().events.insert()` returning 201, verify `CalendarEventResult` returned with `eventId` + `eventLink`
- Idempotent retry (200) — mock returning 200 with existing event, verify same `CalendarEventResult` shape returned successfully
- Idempotency key — verify `requestId` is passed to the Google API call
- API error — verify error propagates with sanitized message
- Token mapping — verify `OAuthTokens` are correctly set on the OAuth2 client

**New test file:** `packages/email-integrations/src/__tests__/resolveCalendarProvider.test.ts`
- `"google"` → returns `GoogleCalendarProvider` instance
- Unknown provider string → throws clear error

**Update test file:** `packages/email-integrations/src/__tests__/oauth.test.ts`
- Verify `GMAIL_SCOPES` now includes `calendar.events` scope

### Phase 1 — Verification

- [ ] Run `vitest run packages/email-integrations` — all new + existing tests pass
- [ ] `CalendarProvider` interface, `CalendarEventInput`, `CalendarEventResult`, `CalendarProviderType` importable from `@moix197/email-integrations/server`
- [ ] `resolveCalendarProvider("google")` returns a valid provider instance
- [ ] OAuth callback persists granted scopes to `scopes` array on every connect/reconnect
- [ ] `hasCalendarScope(integration.scopes)` returns correct result based on granted scopes

---

## Phase 2: CalendarSuggestion Model + Config

### 2a. Mongoose model

**New file:** `apps/base-app/src/data/models/CalendarSuggestion.model.ts`

Key fields:
- `tenantId` (ObjectId, required, indexed)
- `aiEmailDraftId` (ObjectId, ref AiEmailDraft)
- `incomingEmailId` (ObjectId, ref IncomingEmail)
- `integrationId` (ObjectId, ref EmailIntegration)
- `provider` (String, enum: `["google"]` — constrained to known `CalendarProviderType` values. Used to resolve the correct `CalendarProvider` at runtime)
- `summary`, `description` (String — AI-generated event title/body)
- `startDateTime`, `endDateTime` (String — ISO 8601, nullable — AI may not resolve dates)
- `attendees` ([String] — email addresses)
- `location` (String, optional)
- `timeZone` (String, required — set from AI response or user's browser timezone at pipeline time)
- `status` (String, enum from `CalendarSuggestionStatusValues`: `pending`, `approved`, `rejected`, `creating`, `created`, `failed`)
- `userEdits` (subdocument, all nullable):
  - `summary`, `description`, `startDateTime`, `endDateTime`, `location`, `timeZone` (String)
  - `attendees` ([String])
- `calendarEventId`, `calendarEventLink` (String — provider-agnostic refs populated after creation)
- `approvedBy` (ObjectId, ref UserTenant — stores `userTenantId`, NOT `userId`), `approvedAt` (Date)
- `errorMessage` (String)
- `confidenceScore` (Number)
- `resolvedAt` (Date — set only when status reaches a terminal state: `rejected`, `created`, or `failed`)
- `claimedAt` (Date — set when worker claims the job via `approved → creating` transition. Used to detect orphaned `creating` documents if a worker crashes mid-execution)
- `createdAt` (Date, auto)

Indexes:
- `{ tenantId: 1, aiEmailDraftId: 1 }` — primary lookup
- `{ tenantId: 1, status: 1 }` — status filtering
- `{ resolvedAt: 1 }` with TTL of 90 days — only deletes documents that have reached a terminal state (where `resolvedAt` was set). Documents in `pending`, `approved`, or `creating` states have no `resolvedAt` and are never TTL'd

### 2b. Register model

**File:** `apps/base-app/src/data/models/models.ts`
- Import and add CalendarSuggestion to the models registry

### 2c. Config category

**New file:** `apps/base-app/src/data/config/calendarSuggestions.ts`

Following `aiEmailDrafts.ts` pattern:
- `data.name: "calendarSuggestions"`, `hideFromNav: true`
- **State machine enforcement in `beforeUpdate`**:
  - Validate that the requested status transition is allowed per `CALENDAR_SUGGESTION_TRANSITIONS`. Reject invalid transitions with a 400 error
  - On `status: "approved"`:
    - Check that `status` was `"pending"` (idempotent — if already `approved`, return existing without error)
    - **Scope pre-check**: Load linked `EmailIntegration` by `integrationId` and check `hasCalendarScope(integration.scopes)`. If false, reject with 400 error: "Calendar access not granted — reconnect your email integration to enable calendar events". The status stays `pending`, giving the user an actionable error immediately
    - `addValue` sets `approvedBy` (userTenant._id) and `approvedAt` (now)
  - On `status: "pending"` (retry from failed):
    - Clear `errorMessage` and `resolvedAt` (re-enables the document for the approval lifecycle)
  - On terminal status (`rejected`, `created`, `failed`):
    - Set `resolvedAt` to current date (enables TTL cleanup)
- **`afterUpdate`**:
  - On `status: "approved"`:
    - `scheduleJob` enqueues `AI_CALENDAR_CREATE_EVENT` on `AI_PIPELINE` queue
  - On `status: "created"`:
    - Send notification via `@moix197/notifications` to the `approvedBy` userTenant: "Calendar event created: {summary}" with link to `calendarEventLink`. The user may have navigated away — this closes the async feedback loop
  - On any status change → `broadcastRefetch` for `calendarSuggestions` and `aiEmailDrafts`
- **Custom actions**:
  - "Approve" action: `actionType: "updateField"`, `field: "status"`, `value: "approved"`, `showWhen: { field: "status", equals: "pending" }`
  - "Reject" action: `actionType: "updateField"`, `field: "status"`, `value: "rejected"`, `showWhen: { field: "status", equals: "pending" }`
  - "Retry" action: `actionType: "updateField"`, `field: "status"`, `value: "pending"`, `showWhen: { field: "status", equals: "failed" }`

### 2d. Register in configs

**File:** `apps/base-app/src/data/config/configs.ts`
- Import and register `calendarSuggestions`

### Phase 2 — Testing

**New test file:** `packages/helpers/src/__tests__/calendarSuggestionTransitions.test.ts`
- Valid transitions: `pending → approved`, `pending → rejected`, `failed → pending` (retry), `approved → failed` (scope/validation)
- Invalid transitions: `pending → created`, `pending → creating`, `rejected → pending`, `created → pending`
- Idempotent approval: `approved → approved` returns existing without error
- `resolvedAt` set on terminal states (`rejected`, `created`, `failed`), NOT on `pending` or `approved`

### Phase 2 — Verification

- [ ] `CalendarSuggestion` model registered in `models.ts`
- [ ] `calendarSuggestions` config registered in `configs.ts`
- [ ] Run `explain_category calendarSuggestions` via MCP — verify config is visible with correct hooks
- [ ] `get_schema calendarSuggestions` — verify all fields present including `userEdits` subdocument with `timeZone`
- [ ] Indexes created: `{ tenantId: 1, aiEmailDraftId: 1 }`, `{ tenantId: 1, status: 1 }`, TTL on `resolvedAt`
- [ ] State machine enforced: manually test PATCH with invalid transition → 400 error
- [ ] Scope pre-check: approve suggestion with no calendar scope → 400 error, status stays `pending`
- [ ] `resolvedAt` set on terminal transitions, cleared on `failed → pending` retry
- [ ] `claimedAt` field present on model
- [ ] Notification sent on `creating → created` transition

---

## Phase 3: Extend AI Generation Prompt

### 3a. Update generation prompt

**File:** `packages/ai/src/prompts/generationPrompt.ts` (lines 28-41)

**Inject date/timezone context** (critical for relative date resolution):
- Add `Today's date: {ISO 8601 date}` and `Timezone: {IANA timezone}` to the prompt context variables
- The pipeline orchestrator must pass these values when building the prompt
- **Timezone source resolution chain** (in priority order):
  1. **Integration-level timezone**: Check if `EmailIntegration` has a `timezone` field (from the user's Google account locale or set manually). If present, use it
  2. **Project/tenant context**: Check if `contextSnapshot` or project data loaded during `runContextBuild` includes a timezone (e.g., `Weddings.timezone`, `Task.event.timezone`)
  3. **Browser timezone**: If the frontend session passed a timezone header (e.g., `X-Timezone: America/New_York`), use it. This should be set in the API call that triggers the pipeline
  4. **UTC fallback**: Last resort. Log a warning when falling back to UTC so we can track how often this happens and decide whether to add a tenant-level timezone field
  - **Implementation note**: During Phase 0/1 implementation, inspect the `EmailIntegration` model and `contextSnapshot` shape to determine which sources are already available. If none exist, add a `timezone` field to `EmailIntegration` (set from Google account settings during OAuth callback) as the primary source

Extend the JSON schema instruction to include:
```
"calendarSuggestions": [
  {
    "summary": "<event title>",
    "description": "<brief description>",
    "startDateTime": "<ISO 8601 datetime with timezone, or null if unresolvable>",
    "endDateTime": "<ISO 8601 datetime with timezone, or null if unresolvable>",
    "attendees": ["<email>"],
    "location": "<location or null>",
    "confidence": <0.0-1.0>
  }
]
```

Updated instruction: *"Today's date is {date} in timezone {tz}. If the email implies a meeting, call, appointment, or any schedulable event, include calendarSuggestions with resolved ISO 8601 datetimes using the provided timezone. If the date/time cannot be determined, set startDateTime/endDateTime to null — the user can fill them in. If no event is implied, return an empty array."*

### 3b. Update AI types

**File:** `packages/ai/src/types.ts`
- Add `CalendarSuggestionFromAI` interface (with nullable `startDateTime`/`endDateTime`)
- Add `calendarSuggestions?: CalendarSuggestionFromAI[]` to `GenerationResult`

### 3c. Update ai-email types

**File:** `packages/ai-email/src/types.ts`
- Add `calendarSuggestions?: CalendarSuggestionData[]` to `DraftResult`

### 3d. Update draft generator

**File:** `packages/ai-email/src/pipeline/draftGenerator.ts` (line 107-113)
- Extract `calendarSuggestions` from `result` and include in returned `DraftResult`
- **Validate email format** on any `attendees` entries — strip invalid entries before returning

### Phase 3 — Testing

**Update test file:** `packages/ai/src/__tests__/generationPrompt.test.ts`
- Verify prompt includes `calendarSuggestions` JSON schema in output instructions
- Verify prompt includes `Today's date` and `Timezone` context variables when provided
- Verify empty `calendarSuggestions` array instruction when no event implied

**Update test file:** `packages/ai/src/__tests__/generate.test.ts`
- Verify `GenerationResult` now includes `calendarSuggestions` field when present in LLM response
- Verify missing `calendarSuggestions` in LLM response defaults to empty array

**Update test file:** `packages/ai-email/src/__tests__/draftGenerator.test.ts`
- Verify calendar suggestions are passed through from `GenerationResult` to `DraftResult`
- Verify invalid attendee emails are stripped (e.g., `"not-an-email"` removed, `"user@example.com"` kept)
- Verify empty `calendarSuggestions` array in `DraftResult` when LLM returns none

### Phase 3 — Verification

- [ ] Run `vitest run packages/ai` — all new + existing tests pass
- [ ] Run `vitest run packages/ai-email` — all new + existing tests pass (draftGenerator)
- [ ] `CalendarSuggestionFromAI` type importable from `@moix197/ai`
- [ ] `GenerationResult.calendarSuggestions` field exists in types
- [ ] `DraftResult.calendarSuggestions` field exists in types

---

## Phase 4: Pipeline Integration — Save Calendar Suggestions

### 4a. Update pipeline orchestrator

**File:** `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` (after line 479)

After saving draft fields to `aiEmailDrafts`, check if `draftResult.calendarSuggestions` is non-empty:

1. **Resolve timezone**: Check if the context snapshot from `runContextBuild` includes a project timezone (e.g., from `Weddings.timezone` or `Task.event.timezone`). If not available, use the timezone from the AI response or fall back to UTC. Store the resolved timezone for all suggestions
2. For each suggestion, call `deps.addItemToDb` to create a `CalendarSuggestion` document with:
   - `status: "pending"`, `tenantId`, `aiEmailDraftId`, `incomingEmailId`, `integrationId`, `provider: "google"` (from integration — currently only Google)
   - AI-generated fields: `summary`, `description`, `startDateTime`, `endDateTime`, `attendees`, `location`, `confidenceScore`
   - `timeZone`: from AI response if present, else resolved timezone from step 1
   - **Auto-include attendees**: Append the email sender's address (from `IncomingEmail.from`) and the integration's email (from `EmailIntegration.email`) if not already in the attendees list
3. Wrap in try/catch — failure here should NOT fail the draft pipeline. The `catch` block MUST emit a structured log with `tenantId`, `aiEmailDraftId`, and the error message — silent swallowing makes these failures invisible in production

### Phase 4 — Testing

**Update test file:** `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts`
- Happy path: draft with 2 calendar suggestions → both `CalendarSuggestion` docs created with `status: "pending"`
- No suggestions: draft with empty `calendarSuggestions` → no docs created
- Pipeline isolation: suggestion save failure does NOT fail the draft pipeline (draft still saved successfully)
- Auto-attendees: email sender + integration email auto-appended to attendees if not already present
- Timezone resolution: AI timezone used when present, context timezone used as fallback
- Tenant isolation: all `addItemToDb` calls include `tenantId`

### Phase 4 — Verification

- [ ] Run `vitest run packages/ai-email` — all new + existing tests pass
- [ ] Manual test: trigger draft generation on email with "let's meet Tuesday" → verify `CalendarSuggestion` doc created in DB with `status: "pending"`
- [ ] Manual test: trigger draft generation on email with no event → verify no `CalendarSuggestion` doc created

---

## Phase 5: Calendar Event Creation Worker

### 5a. Add job type

**File:** `packages/queue/src/types.ts` (line 104)
- Add `"AI_CALENDAR_CREATE_EVENT"` to `AiPipelineJobData.type` union
- Add `calendarSuggestionId?: string` to `AiPipelineJobData`

### 5b. Add enqueue function

**File:** `packages/ai-email/src/queueAdapter.ts`
- Add `enqueueCalendarCreateEvent({ calendarSuggestionId, tenantId, integrationId })`

### 5c. Add worker handler

**File:** `packages/ai-email/src/workers/aiPipelineWorker.ts`
- Add `"AI_CALENDAR_CREATE_EVENT"` case to job dispatcher (follows existing `else if` pattern)
- Calls new `runCalendarEventCreation` function

### 5d. Create calendar event creator

**New file:** `packages/ai-email/src/pipeline/calendarEventCreator.ts`

Logic:
1. Load `CalendarSuggestion` by ID **with `tenantId` in the filter** (tenant isolation — never query without `tenantId`)
2. **Atomic claim**: `findOneAndUpdate` status from `approved` → `creating` with `{ returnDocument: "before" }` and set `claimedAt` to current date. **If returned doc is `null`** (already claimed or wrong status), **log and return cleanly** — do NOT throw. Throwing causes BullMQ to retry the job infinitely against a document that will never match. This is the idempotency guard for duplicate jobs
3. **Verify parent draft exists**: Load `AiEmailDraft` by `aiEmailDraftId` — if deleted/missing, mark suggestion `failed` with "Parent email draft no longer exists"
4. Load `EmailIntegration` by `integrationId` **with `tenantId`** — if disconnected or deleted, mark `failed` with "Email integration disconnected — reconnect to create this event"
5. Refresh token if needed (reuse `refreshAccessToken` from `email-integrations`). **Persist refreshed tokens back** to the `EmailIntegration` document using `updateItemFromDb` with `tenantId` in the filter (prevents token expiration on subsequent jobs). **Token refresh race condition**: Two concurrent jobs for the same integration may race on refresh. At v1 volume this is acceptable — if one gets `invalid_grant`, the `failed → pending` retry path handles it. Revisit with a Redis lock on `integrationId` if concurrency increases
6. Check `hasCalendarScope(integration.scopes)` — if false, mark `failed` with "Calendar access was revoked — reconnect your email integration to re-enable calendar events" (this is a safety net; the `beforeUpdate` scope check in Phase 2c should catch this earlier. This message is actionable so the user knows what to do)
7. **Resolve provider**: call `resolveCalendarProvider(suggestion.provider)` to get the correct `CalendarProvider` implementation
8. **Validate dates**: Check that resolved `startDateTime` < `endDateTime`. If not (user edit error or AI hallucination), mark `failed` with "Event end time must be after start time". If either date is null/empty after considering `userEdits`, mark `failed` with "Event dates are required — please edit the suggestion with specific dates before approving"
9. Build `CalendarEventInput`:
   - Use `suggestion.userEdits?.summary ?? suggestion.summary` pattern for all fields
   - `timeZone`: `suggestion.userEdits?.timeZone ?? suggestion.timeZone` (must be resolved, never null at this point)
10. Call `provider.createEvent(tokens, eventInput, suggestion._id.toString())` — pass `_id` as idempotency key to prevent duplicate events on BullMQ retry
11. On success: update status → `created`, save `calendarEventId` + `calendarEventLink` from `CalendarEventResult`, set `resolvedAt` to now
12. On failure:
    - **Rate limiting (HTTP 429 or `rateLimitExceeded`)**: Do NOT mark as `failed`. Instead, throw an error so BullMQ retries with exponential backoff. The `creating` status stays, and the atomic claim in step 2 will succeed again on retry since the document is still in `creating` state (adjust claim to also accept `creating` if `claimedAt` is older than the retry timeout). Log: "Rate limited by {provider} — will retry"
    - **Permanent failures** (invalid event data, scope revoked, integration deleted): Update status → `failed`, save sanitized `errorMessage` (don't leak internal API errors to user), set `resolvedAt` to now
    - **Transient failures** (network error, 5xx from provider): Throw so BullMQ retries. Same `creating` state handling as rate limiting

**Structured logging** at each step: include `tenantId`, `calendarSuggestionId`, `integrationId`, `provider` in every log line.

### 5e. Orphaned `creating` cleanup

**File:** `packages/ai-email/src/pipeline/calendarOrphanCleanup.ts` (new)

A scheduled job (BullMQ repeatable or cron) that runs every 15 minutes:
1. Query `CalendarSuggestion` documents with `status: "creating"` and `claimedAt` older than 10 minutes
2. For each orphaned document, update `status → "failed"`, set `errorMessage: "Event creation timed out — please retry"`, set `resolvedAt` to now
3. Log each orphaned document found with `tenantId`, `calendarSuggestionId`, `claimedAt`

This handles the case where a worker crashes after claiming (`approved → creating`) but before completing. Without this, the document would be stuck in `creating` forever and never TTL'd.

**Register** the repeatable job in the queue setup (same file that registers other repeatable jobs).

### Phase 5 — Testing

**New test file:** `packages/ai-email/src/__tests__/calendarEventCreator.test.ts`

All tests use DI mocks (`vi.fn()`) — no real DB, no real Google API calls.

| Test case | Description |
|---|---|
| Happy path | Mock `createEvent` → status `created`, `calendarEventId` + `calendarEventLink` saved, `resolvedAt` set |
| API permanent failure | `createEvent` throws non-retriable error → status `failed`, sanitized `errorMessage` set, `resolvedAt` set |
| API rate limited | `createEvent` throws 429/rateLimitExceeded → error thrown (not caught), status stays `creating`, BullMQ retries |
| API transient failure | `createEvent` throws 5xx/network error → error thrown, BullMQ retries |
| Missing scope | `hasCalendarScope` returns false → status `failed` with actionable message, no API call |
| Duplicate job | Atomic claim returns null → job logs and returns cleanly, no throw, no side effects |
| Token refresh + persist | `needsRefresh` returns true → `refreshAccessToken` called → new tokens persisted to integration via `updateItemFromDb` |
| Token refresh permanent failure | `refreshAccessToken` returns `{ ok: false, permanent: true }` → status `failed`, integration marked disconnected |
| Date validation: end before start | `endDateTime < startDateTime` → status `failed` with clear message |
| Date validation: null dates | Neither AI nor user provided dates → status `failed` with "dates required" message |
| User edits override | `userEdits.summary` present → used instead of `suggestion.summary` in `CalendarEventInput` |
| User edits timeZone | `userEdits.timeZone` present → used instead of `suggestion.timeZone` |
| Deleted parent draft | `aiEmailDraftId` not found → status `failed` with "draft no longer exists" |
| Disconnected integration | `integrationId` not found or status `disconnected` → status `failed` with clear message |
| Tenant isolation | Load suggestion query includes `tenantId`; load integration query includes `tenantId` |
| Idempotency key | Verify `suggestion._id.toString()` passed as `idempotencyKey` to `provider.createEvent` |
| ClaimedAt set | Atomic claim sets `claimedAt` to current date on the `creating` transition |

**New test file:** `packages/ai-email/src/__tests__/calendarOrphanCleanup.test.ts`
- Orphaned doc (status `creating`, `claimedAt` > 10 min ago) → status `failed`, `resolvedAt` set, error message set
- Fresh doc (status `creating`, `claimedAt` < 10 min ago) → not touched
- Non-creating status docs → not touched
- Multiple orphaned docs → all updated

**Update test file:** `packages/ai-email/src/__tests__/queueAdapter.test.ts`
- Verify `enqueueCalendarCreateEvent` enqueues job with correct type + data

### Phase 5 — Verification

- [ ] Run `vitest run packages/ai-email` — all new + existing tests pass
- [ ] `AI_CALENDAR_CREATE_EVENT` job type exists in `packages/queue/src/types.ts`
- [ ] `enqueueCalendarCreateEvent` function exported from `@moix197/ai-email/server`
- [ ] Worker dispatches `AI_CALENDAR_CREATE_EVENT` to `runCalendarEventCreation`
- [ ] Manual test: approve a calendar suggestion → verify job enqueued, event created in Google Calendar, status → `created`, notification sent
- [ ] Manual test: approve suggestion with no calendar scope → verify 400 error at approval time (scope pre-check), status stays `pending`
- [ ] Orphan cleanup job registered as repeatable (every 15 min)
- [ ] Manual test: simulate orphaned `creating` doc (set `claimedAt` > 10 min ago) → verify cleanup moves to `failed`

---

## Phase 6: UI Integration (Config-Driven)

### 6a. Show calendar suggestions in draft detail

**File:** `apps/base-app/src/data/config/aiEmailDrafts.ts`
- Add `related` section linking to `calendarSuggestions` by `aiEmailDraftId`
- This provides the draft UI with the list of linked suggestions without needing a denormalized boolean

### 6b. Calendar suggestion form with approval actions

Already handled in Phase 2c config — the `calendarSuggestions` config defines:
- Editable `userEdits` fields (summary, description, dates, attendees, location, timeZone)
- Custom actions: Approve (→ `approved`), Reject (→ `rejected`), Retry (→ `pending` from `failed`)
- `calendarEventLink` displayed as read-only link when `status === "created"` — **only visible to the integration owner** (the userTenant whose `integrationId` matches)

### 6c. "Grant Calendar Access" action for existing users

**File:** `apps/base-app/src/data/config/emailIntegrations.ts`

The current `showWhen` system only supports single-field conditions (`equals`, `in`, `notEquals`). There's no `and` combinator or `contains` operator for arrays. Two approaches:

**Option A (simpler)**: Reuse the existing "Reconnect" action (already defined at line 68-78, `showWhen: { field: "status", equals: "disconnected" }`). Add a second custom action:
```typescript
{
    label: "Update Permissions",
    title: "Re-authorize to grant calendar access",
    popoverText: "Update",
    icon: "FaCalendarPlus",
    color: "blue",
    actionType: "backendAction",
    endpoint: "/api/email/connect/gmail",
    responseAction: "openInNewTab",
    responseField: "authUrl",
    showWhen: { field: "status", equals: "connected" },
}
```
This action is always visible when connected. It triggers a reconnect flow where Google's consent screen lets the user grant/revoke scopes. After reconnect, the `scopes` array is updated.

**Option B (if `showWhen` is extended)**: Extend the `showWhen` evaluator to support `and` arrays and array `contains`. This would allow: `showWhen: { and: [{ field: "status", equals: "connected" }, { field: "scopes", notContains: "calendar.events" }] }`. Only show the action when connected AND calendar scope is missing. **This is more work but cleaner UX — only show the button when needed.**

**Recommendation**: Start with Option A (no `showWhen` changes needed). Track Option B as a follow-up if the always-visible button creates confusion.

- **Security**: The reconnect route must verify session + `userTenantId` ownership against the integration's `tenantId` via `requireUserWithRole` (prevents CSRF scope escalation)

### 6d. Existing user notification

- After deployment, send a one-time notification (via `@moix197/notifications`) to all tenants with connected Gmail integrations informing them of the new calendar feature and prompting re-authorization
- This can be a simple script or a one-time queue job — does not need to be part of the config-driven system

### Phase 6 — Verification

- [ ] Draft detail view shows related calendar suggestions section (via `related` config)
- [ ] Calendar suggestion shows editable `userEdits` fields (summary, description, dates, attendees, location, timeZone)
- [ ] Approve/Reject/Retry custom actions render with correct `showWhen` conditions
- [ ] `calendarEventLink` displayed as read-only link only when `status === "created"` and only to integration owner
- [ ] "Update Permissions" action visible on email integrations when `status === "connected"`
- [ ] "Update Permissions" action triggers reconnect flow correctly
- [ ] Reconnect route verifies `userTenantId` ownership (CSRF protection)
- [ ] Run `explain_category calendarSuggestions` and `explain_category emailIntegrations` via MCP — verify configs reflect all changes

---

## Phase 7: Documentation

All README updates consolidated here to avoid friction during implementation. Update these after all code phases are complete.

### 7a. `packages/email-integrations/README.md`

1. **Architecture Overview** — update directory tree to include:
   ```
   └── src/
       ├── calendar/
       │   ├── types.ts                  ← CalendarProvider interface, CalendarEventInput, CalendarEventResult
       │   └── resolveCalendarProvider.ts ← runtime provider resolver
       ├── providers/
       │   ├── gmail/
       │   │   └── ...                   (existing)
       │   └── google-calendar/
       │       ├── googleCalendarProvider.ts  ← CalendarProvider implementation for Google
       │       └── index.ts
   ```

2. **New section: "Calendar Integration"** — provider-agnostic design, Google Calendar implementation, OAuth scope handling, idempotency via `requestId`

3. **Key interfaces table** — add `CalendarProviderType`, `CalendarEventInput`, `CalendarEventResult`, `CalendarProvider`, `resolveCalendarProvider()`

4. **New section: "Adding a New Calendar Provider"** — step-by-step guide mirroring "Adding a New Email Provider" format

5. **Config-Driven Actions** — document "Update Permissions" action

6. **Testing table** — add `googleCalendarProvider.test.ts` and `resolveCalendarProvider.test.ts`

### 7b. `packages/ai/README.md`

1. **Types table** — add `CalendarSuggestionFromAI`
2. **`GenerationResult`** — note optional `calendarSuggestions` array
3. **Prompt Builders** — note `currentDate` and `timezone` context variables

### 7c. `packages/ai-email/README.md`

1. **Pipeline Overview** — update flow diagram to include calendar suggestion extraction step
2. **New section: "Calendar Suggestion Extraction"** — LLM → DraftResult → CalendarSuggestion documents, auto-attendee logic, timezone resolution
3. **New section: "Calendar Event Creation Worker"** — job type, worker flow, failure modes table, structured logging
4. **Exports table** — add `enqueueCalendarCreateEvent`
5. **Testing table** — add all new test files

### 7d. `packages/helpers/README.md`

1. Add `hasCalendarScope` helper to API section
2. Add `CalendarSuggestionStatus` types and helpers
3. Add `CALENDAR_SUGGESTION_TRANSITIONS` state machine

---

## Implementation Order

```
Phase 0 (Status types + RBAC + helpers)  ──┐  must be first
                                            │
Phase 1 (OAuth + Calendar API)            ──┼── can be parallel after Phase 0
Phase 2 (Model + Config)                  ──┘
                                            │
Phase 3 (AI Prompt)                       ──┤  depends on Phase 2 types
Phase 4 (Pipeline saves)                  ──┤  depends on Phases 2 + 3
Phase 5 (Event creation worker + orphan cleanup) ──┤  depends on Phases 1 + 2
Phase 6 (UI config + notification)        ──┘  depends on Phase 2
                                            │
Phase 7 (Documentation)                   ──── after all code phases
```

---

## Key Files to Modify

| File | Change |
|---|---|
| `packages/helpers/src/types/statusTypes.ts` | Add `CalendarSuggestionStatus` type, transition map, helpers |
| `packages/helpers/src/utils/calendarHelpers.ts` | New — `hasCalendarScope` helper |
| `packages/email-integrations/src/calendar/constants.ts` | New — `GOOGLE_CALENDAR_SCOPE` constant |
| `packages/email-integrations/src/providers/gmail/oauth.ts` | Add calendar scope (import from constants) |
| `packages/ai/src/prompts/generationPrompt.ts` | Extend JSON schema for calendar suggestions + inject date/tz context |
| `packages/ai/src/types.ts` | Add `CalendarSuggestionFromAI` type |
| `packages/ai-email/src/types.ts` | Add `calendarSuggestions` to `DraftResult` |
| `packages/ai-email/src/pipeline/draftGenerator.ts` | Pass through calendar suggestions + validate attendee emails |
| `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | Save suggestions after draft generation, resolve timezone, auto-include attendees |
| `packages/ai-email/src/workers/aiPipelineWorker.ts` | Handle `AI_CALENDAR_CREATE_EVENT` job |
| `packages/ai-email/src/queueAdapter.ts` | Add enqueue function |
| `packages/queue/src/types.ts` | Add job type |
| `apps/base-app/src/data/models/models.ts` | Register new model |
| `apps/base-app/src/data/config/configs.ts` | Register new config |
| `apps/base-app/src/data/config/aiEmailDrafts.ts` | Add related `calendarSuggestions` |
| `apps/base-app/src/data/config/emailIntegrations.ts` | Add "Update Permissions" custom action |
| `apps/base-app/src/app/api/email/callback/gmail/route.ts` | Persist granted scopes to `scopes` array on every callback |
| RBAC roles registry | Add `calendarSuggestions:read` and `calendarSuggestions:update` permissions |

## New Files

| File | Purpose |
|---|---|
| `packages/helpers/src/utils/calendarHelpers.ts` | `hasCalendarScope` helper — derives calendar scope status from `scopes` array |
| `packages/email-integrations/src/calendar/types.ts` | Provider-agnostic `CalendarProvider` interface, `CalendarEventInput`, `CalendarEventResult`, `CalendarProviderType` enum |
| `packages/email-integrations/src/calendar/resolveCalendarProvider.ts` | Runtime provider resolver (maps `"google"` → `GoogleCalendarProvider`) |
| `packages/email-integrations/src/providers/google-calendar/googleCalendarProvider.ts` | Google Calendar implementation of `CalendarProvider` with idempotency key support |
| `packages/email-integrations/src/providers/google-calendar/index.ts` | Re-exports |
| `apps/base-app/src/data/models/CalendarSuggestion.model.ts` | Mongoose schema with `provider` enum, `userEdits` subdocument (incl. `timeZone`), TTL index on `resolvedAt` |
| `apps/base-app/src/data/config/calendarSuggestions.ts` | Config category with state machine validation, scope pre-check in `beforeUpdate`, lifecycle hooks, custom actions |
| `packages/ai-email/src/pipeline/calendarEventCreator.ts` | Worker logic — tenant-isolated fetch, atomic claim, token persistence, date validation, provider resolution, structured logging |
| `packages/email-integrations/src/calendar/constants.ts` | Centralized `GOOGLE_CALENDAR_SCOPE` constant — single source of truth for the scope string |
| `packages/ai-email/src/pipeline/calendarOrphanCleanup.ts` | Scheduled job that moves stale `creating` documents (claimedAt > 10 min) to `failed` |

---

## Security Checklist

- [ ] **Tenant isolation**: Every DB query includes `tenantId` in filter (model, worker, config) — including the `updateItemFromDb` call for token refresh
- [ ] **Token handling**: OAuth tokens never in queue payloads — only `integrationId`. Refreshed tokens persisted back to DB with `tenantId` filter
- [ ] **Attendee validation**: RFC 5322 email format validation before saving and before sending to Google API. No DNS/MX lookups (latency, unreliable). Validation failures do not leak information about other tenants' contacts
- [ ] **Scope escalation prevention**: Reconnect route uses `requireUserWithRole` with `userTenantId` ownership check
- [ ] **State machine enforcement**: `beforeUpdate` hook rejects invalid transitions (no direct PATCH to `created`)
- [ ] **Scope pre-check**: `beforeUpdate` checks `hasCalendarScope` before allowing `pending → approved`
- [ ] **Calendar link visibility**: `calendarEventLink` only shown to integration owner
- [ ] **Error message sanitization**: Internal API errors not leaked to user-facing `errorMessage` field
- [ ] **Scope persistence**: Callback always **replaces** (not appends to) the stored `scopes` array (handles user deselecting scope)
- [ ] **`approvedBy` uses `userTenantId`**: Not `userId` — per platform naming conventions
- [ ] **Scope constant centralized**: `GOOGLE_CALENDAR_SCOPE` in `email-integrations/src/calendar/constants.ts` — never inline the scope string

---

## Final End-to-End Verification

After all phases are complete, run these integration checks:

1. **Full pipeline test**: Send an email mentioning "let's meet Tuesday at 3pm" → verify:
   - `CalendarSuggestion` doc created with `status: "pending"`, resolved ISO datetime, timezone
   - Suggestion visible in draft detail UI via `related` section
2. **Approval flow**: Approve the suggestion → verify:
   - `AI_CALENDAR_CREATE_EVENT` job enqueued
   - Event created in Google Calendar
   - Status → `created`, `calendarEventId` + `calendarEventLink` populated, `resolvedAt` set
   - `calendarEventLink` visible in UI
   - Notification sent to the `approvedBy` userTenant
3. **Double-approve**: Approve same suggestion twice → verify no duplicate job, no duplicate event
4. **Reject flow**: Create new suggestion, reject it → status `rejected`, `resolvedAt` set, no job enqueued
5. **Retry flow**: Create suggestion, force `failed` status → "Retry" action → status back to `pending`, `resolvedAt` cleared → re-approve → event created
6. **Invalid transition**: PATCH `pending → created` directly → verify 400 error
7. **No calendar scope**: Connect Gmail without calendar scope → approve suggestion → verify 400 error at approval time: "Calendar access not granted", status stays `pending`
8. **OAuth reconnect**: Use "Update Permissions" → reconnect → verify `scopes` array includes calendar scope
9. **Partial scope deselection**: Reconnect but deselect calendar in Google consent → verify `scopes` array no longer includes calendar scope
10. **No event in email**: Send email with no meeting language → verify no `CalendarSuggestion` created
11. **Calendar invite email**: Send a calendar invite → verify it's classified as `calendar_invite`, skipped entirely (no draft, no suggestion)
12. **Orphan recovery**: Force a suggestion into `creating` status with `claimedAt` > 10 minutes ago → wait for cleanup job → verify status → `failed` with timeout message
13. **Rate limiting**: Mock Google Calendar API returning 429 → verify job retries (status stays `creating`), eventually succeeds on next attempt
14. **MCP verification**: Run `explain_category calendarSuggestions` — config registered correctly with all hooks

### Test Suite Summary

Run all affected test suites after all phases:

```bash
vitest run packages/helpers
vitest run packages/email-integrations
vitest run packages/ai
vitest run packages/ai-email
```

**New test files created:**
| File | Phase | Coverage |
|---|---|---|
| `packages/helpers/src/__tests__/calendarSuggestionTransitions.test.ts` | 2 | State machine transitions, `resolvedAt` setting, idempotent approval |
| `packages/helpers/src/__tests__/calendarHelpers.test.ts` | 0 | `hasCalendarScope` with various scope arrays |
| `packages/email-integrations/src/__tests__/googleCalendarProvider.test.ts` | 1 | Google Calendar API mapping, idempotency key, error handling |
| `packages/email-integrations/src/__tests__/resolveCalendarProvider.test.ts` | 1 | Provider resolution, unknown provider error |
| `packages/ai-email/src/__tests__/calendarEventCreator.test.ts` | 5 | Full worker lifecycle — 17 test cases covering all failure modes including rate limiting and transient errors |
| `packages/ai-email/src/__tests__/calendarOrphanCleanup.test.ts` | 5 | Orphaned `creating` doc cleanup — stale vs fresh, non-creating ignored |

**Updated test files:**
| File | Phase | Changes |
|---|---|---|
| `packages/email-integrations/src/__tests__/oauth.test.ts` | 1 | Verify calendar scope in `GMAIL_SCOPES` |
| `packages/ai/src/__tests__/generationPrompt.test.ts` | 3 | Calendar JSON schema in prompt, date/tz context |
| `packages/ai/src/__tests__/generate.test.ts` | 3 | `calendarSuggestions` in `GenerationResult` |
| `packages/ai-email/src/__tests__/draftGenerator.test.ts` | 3 | Calendar suggestions passthrough, attendee validation |
| `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts` | 4 | Suggestion save, auto-attendees, timezone, pipeline isolation |
| `packages/ai-email/src/__tests__/queueAdapter.test.ts` | 5 | `enqueueCalendarCreateEvent` |

---

## Changes from v1

Summary of all fixes applied from the v1 review:

| # | Change | Reason |
|---|---|---|
| 1 | TTL index on `resolvedAt` instead of `createdAt` | MongoDB TTL applies to all docs — using `createdAt` would delete pending suggestions |
| 2 | Added `approved → failed` to state machine | Worker and `beforeUpdate` need this transition for scope/validation failures |
| 3 | `CalendarProviderType = "google"` not `"gmail"` | Google Calendar is a separate service from Gmail |
| 4 | Added `timeZone` to `userEdits` subdocument | Worker references `userEdits?.timeZone` but it was missing from the schema |
| 5 | Transition tests in `packages/helpers` not `packages/ai-email` | State machine is defined in `helpers/types/statusTypes.ts` |
| 6 | Eliminated `calendarScopeGranted` boolean | Derived from existing `scopes` array via `hasCalendarScope()` helper — no boolean sync risk |
| 7 | Eliminated `hasCalendarSuggestions` boolean on draft | `related` config section provides this info — no denormalized flag needed |
| 8 | Timezone: acknowledged no tenant-level timezone exists | Plan now specifies timezone resolution chain: AI response → project context → UTC fallback |
| 9 | Job name `AI_CALENDAR_CREATE_EVENT` with `AI_` prefix | Follows existing `AI_PIPELINE` queue naming convention |
| 10 | Scope check moved to `beforeUpdate` (eager) | User gets immediate 400 error instead of delayed `failed` status — better UX |
| 11 | Documented `calendar_invite` skip intent | Clarifies that calendar suggestions only come from non-calendar-invite emails |
| 12 | Documentation consolidated to Phase 7 | Reduces implementation friction |
| 13 | `showWhen` for "Grant Calendar Access" redesigned | Config system doesn't support `and` combinator — redesigned as "Update Permissions" with single-field `showWhen` |
| 14 | `resolvedAt` field for terminal state tracking | Enables accurate TTL and clean separation of active vs resolved suggestions |

---

## Changes from v2

Summary of all fixes applied from the backend architecture review:

| # | Change | Reason |
|---|---|---|
| 1 | Added `claimedAt` field + orphan cleanup job (Phase 5e) | Worker crash after `approved → creating` leaves document stuck forever — no `resolvedAt` means no TTL cleanup. Cleanup job moves stale `creating` docs to `failed` after 10 minutes |
| 2 | Defined timezone resolution chain with 4 sources | "User's context timezone" was undefined. Now: integration timezone → project context → browser header → UTC fallback, with implementation note to inspect existing models |
| 3 | Documented retry semantics: `failed → pending` is intentional | Returning to `pending` (not `approved`) lets user review/edit before re-approving. Extra friction is deliberate |
| 4 | Atomic claim null handling: log and return, never throw | Throwing on null claim causes BullMQ to retry infinitely against a document that will never match |
| 5 | Token refresh race condition acknowledged | Two concurrent jobs for same integration may race on OAuth refresh. Accepted at v1 volume; `failed → pending` retry handles `invalid_grant`. Redis lock noted as future mitigation |
| 6 | Centralized `GOOGLE_CALENDAR_SCOPE` constant | Scope string was at risk of being inlined in multiple places. Now in `email-integrations/src/calendar/constants.ts` as single source of truth |
| 7 | Notification on async `creating → created` | User may navigate away before worker finishes. `afterUpdate` now sends notification via `@moix197/notifications` when event is created |
| 8 | Rate limiting + transient error handling in worker | Worker now distinguishes permanent failures (→ `failed`) from retriable errors (429, 5xx, network — throw for BullMQ retry). Status stays `creating` on retry |
| 9 | Google Calendar provider handles both 200 and 201 | On idempotent retry, Google returns 200 with existing event, not 201. Provider must handle both response codes |
| 10 | OAuth callback replaces scopes, not appends | Appending would retain revoked scopes. Full replacement ensures `scopes` array reflects exactly what was granted |
| 11 | `approvedBy` explicitly stores `userTenantId` | Clarified ref is `UserTenant`, not `User` — per platform naming convention. Using `userId` here would be a silent scoping bug |
| 12 | Attendee validation specified as RFC 5322 | No DNS/MX lookups (latency, unreliable). Validation failures must not leak info about other tenants' contacts |
| 13 | Pipeline catch block requires structured logging | Silent swallow of calendar extraction failure makes production issues invisible. Must log `tenantId`, `aiEmailDraftId`, and error |
| 14 | `resolvedAt` cleared on `failed → pending` retry | Without clearing, the document would be eligible for TTL cleanup while back in active lifecycle |
| 15 | Product note: calendar scope requested by default | All new Gmail connections get calendar scope. Documented as intentional product decision with note about future opt-in flag if needed |
