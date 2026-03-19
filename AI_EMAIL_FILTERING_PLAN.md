# Email Filtering & Classification Improvements — Revised Plan

## Context

The AI email pipeline processes ALL inbox emails — including promotions, newsletters, calendar invites, and vendor outreach. Two problems: (1) the LLM wastes tokens classifying obviously non-actionable emails, and (2) it misclassifies some of them as actionable, generating inappropriate drafts (e.g., replying to a calendar invite).

The original plan relied heavily on Gmail category labels (`CATEGORY_PROMOTIONS`, etc.) to block emails at ingestion. **Problem**: Gmail labels are unreliable — a real client inquiry can get tagged as "promotions". This plan shifts the main filtering to a **deterministic pre-classifier** inside the pipeline (more reliable), and makes Gmail label filtering optional/conservative.

**Guiding principle**: When in doubt, process by AI rather than discard. End users can always ignore or delete.

---

## Phase 1: New Intent Types (smallest change, unblocks everything) [DONE]

### `packages/helpers/src/types/aiEmailTypes.ts`
- Add `"calendar_invite"`, `"newsletter"`, `"unrelated"` to `AiIntentValues` array (before `"unknown"`)

### `apps/base-app/src/data/config/aiEmailConfig.ts`
- Update `skipIntents` to: `["spam", "vendor_outreach", "calendar_invite", "newsletter", "unrelated"]`

### `apps/base-app/src/data/config/aiEmailDrafts.ts`
- Add `{ value: "calendar_invite", name: "Calendar Invite" }`, `{ value: "newsletter", name: "Newsletter" }`, `{ value: "unrelated", name: "Unrelated" }` to the `intent` select options in **all three forms** (`read`, `update`, `readFull`)

**Verify**: Existing tests in `intentClassifier.test.ts` still pass. UI dropdowns render all intent values correctly.

---

## Phase 2: Metadata Enrichment + Pre-Classifier [DONE]

### 2a. Extract metadata during normalization

**`packages/email-integrations/src/providers/gmail/messageNormalizer.ts`**

Extend `NormalizedEmail.rawMetadata`:
```typescript
rawMetadata: {
    labelIds: string[];
    rawHeaders: { /* existing */ };
    contentTypes: string[];       // all MIME types in payload parts (deduplicated)
    listUnsubscribe?: string;     // List-Unsubscribe header (RFC 2369)
    listId?: string;              // List-Id header
};
```

In `normalizeMessage`:
- Extract `List-Unsubscribe` and `List-Id` using existing `getHeader` helper
- Merge content type collection into the existing `extractBody` traversal — refactor into a single `traversePayload` function that returns `{ text, html, contentTypes }` in one pass. Deduplicate `contentTypes` using `[...new Set(allMimeTypes)]` before returning.

**`apps/base-app/src/data/models/IncomingEmail.model.ts`**
- Add `contentTypes: [String]`, `listUnsubscribe: String`, `listId: String` to `rawMetadata` subdocument schema (peers of `labelIds` and `rawHeaders`, NOT inside `rawHeaders`)
- These are pipeline-internal metadata fields, intentionally excluded from `incomingEmails.ts` config forms (not user-editable)

### 2b. Pre-classifier (new file)

**New: `packages/ai-email/src/pipeline/preClassifier.ts`**

Pure function, no side effects:

```typescript
export interface PreClassifyInput {
    from: string;
    subject: string;
    contentTypes: string[];
    listUnsubscribe?: string;
    listId?: string;
}

export interface PreClassifyResult {
    intent: AiIntent;
    confidence: number;      // audit-only — not compared against any threshold, not used for routing
    preClassified: true;
    rule: string;            // which rule matched, for audit trail
}

export function preClassify(input: PreClassifyInput): PreClassifyResult | null
```

Rules (return first match):
1. `contentTypes` includes `"text/calendar"` → `calendar_invite`, confidence 0.95, rule `"content_type_calendar"`
2. `listUnsubscribe` or `listId` is truthy → `newsletter`, confidence 0.90, rule `"list_header"`
3. `from` matches `/^no-?reply@|^notifications?@/i` → `newsletter`, confidence 0.80, rule `"noreply_sender"`
4. No match → return `null` (proceed to LLM)

> **Note**: `mailer-daemon@` is intentionally excluded — bounce notifications are operationally significant and must not be silently discarded.

> **Note**: `confidence` on `PreClassifyResult` is for human-readable audit only. It is not compared against `confidenceThreshold` and does not gate routing decisions. Routing is governed entirely by whether the intent is in `skipIntents`.

### 2c. Integrate in orchestrator

**`packages/ai-email/src/pipeline/pipelineOrchestrator.ts`** — in `runClassification`, AFTER loading the email (~line 170) and BEFORE the `classifying` status update:

1. Build `PreClassifyInput` from email fields:
   - `from`: `email.from?.email ?? ""`
   - `subject`: `email.subject ?? ""`
   - `contentTypes`: `email.rawMetadata?.contentTypes ?? []`
   - `listUnsubscribe`: `email.rawMetadata?.listUnsubscribe`
   - `listId`: `email.rawMetadata?.listId`
2. Call `preClassify(input)`
3. If result is non-null AND `pipelineConfig.skipIntents.includes(result.intent)`:
   - Call `updateDraftStatusAndLog(draftId, "skipped", { intent: result.intent, intentConfidence: result.confidence, preClassified: true, preClassifyRule: result.rule }, ...)` — do NOT set `llmTokensUsed`, `llmProvider`, or `llmModel` (leave null)
   - Call `syncEmailAiStatus(incomingEmailId, "skipped", ...)`
   - Log: `[PipelineOrchestrator] Draft ${draftId} pre-classified as ${result.intent} by rule ${result.rule} — LLM skipped`
   - **Return immediately. Do NOT enqueue context build.** This avoids 2 unnecessary queue jobs + 2 DB writes per filtered email.
4. If result is non-null but intent is NOT in `skipIntents` (future-proofing): proceed to LLM classification as normal
5. If null: proceed to LLM classification as normal
6. **Move `new OpenAI(...)` instantiation** to just before the `classifyIntent()` call (after the pre-classifier check returns null), so pre-classified emails never construct the client

**`apps/base-app/src/data/models/AiEmailDraft.model.ts`**
- Add optional `preClassified: { type: Boolean, default: false }` and `preClassifyRule: String`

**`apps/base-app/src/data/config/aiEmailDrafts.ts`**
- Add `preClassified` (read-only boolean) and `preClassifyRule` (read-only text) to the `readFull` form, so admins can see why a draft was skipped without needing to check logs

> **Note**: `detectedLanguage` will be `null` for pre-classified/skipped drafts since the LLM never runs. This is expected — the column will be blank in the items table for these drafts.

### 2d. Tests

**New: `packages/ai-email/src/__tests__/preClassifier.test.ts`**
- text/calendar → calendar_invite (0.95)
- List-Unsubscribe present → newsletter (0.90)
- List-Id present → newsletter (0.90)
- no-reply@ sender → newsletter (0.80)
- Normal email → returns null
- Priority: text/calendar wins when multiple signals present
- Empty inputs → returns null

**Update: `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts`**
- "pre-classified calendar invite skips LLM and writes skipped status directly"
- "pre-classified newsletter skips LLM and writes skipped status directly"
- "email that does not match pre-classifier proceeds to LLM classification as before"
- "pre-classified draft has `preClassified: true` and `preClassifyRule` in the written fields"
- "pre-classified draft does NOT set `llmTokensUsed`, `llmProvider`, or `llmModel`"
- "OpenAI constructor is not called for a pre-classified email"

---

## Phase 3: Improved Classification Prompt + Hints [DONE]

### `packages/ai-email/src/prompts/classificationPrompt.ts`

**Add `hints?: string[]` to `EmailInput` interface**.

**Rewrite system prompt** to include:

1. **Intent definitions** — one-line description per intent:
   - `inquiry`: Potential/existing client asking about services, pricing, availability
   - `booking_request`: Client wanting to book/reserve/schedule
   - `cancellation`: Client wanting to cancel existing booking
   - `complaint`: Client expressing dissatisfaction
   - `payment_question`: Client asking about invoices/payments/refunds
   - `rescheduling`: Client wanting to change date/time
   - `feedback`: Client sharing positive/constructive feedback
   - `follow_up`: Continuation of existing conversation with a client
   - `vendor_outreach`: Someone SELLING to the business, not buying
   - `calendar_invite`: Calendar invitations, meeting requests, event RSVPs
   - `newsletter`: Newsletters, mailing lists, marketing, automated notifications
   - `unrelated`: No connection to business clients/projects/operations
   - `spam`: Unsolicited commercial email, phishing, junk
   - `unknown`: ONLY when genuinely unclassifiable (should be rare)

2. **Disambiguation rules**:
   - Prefer specific non-actionable intent over `unknown`
   - Calendar keywords → prefer `calendar_invite`
   - Bulk-sent content, digests, unsubscribe mentions → prefer `newsletter`
   - When unsure between actionable and non-actionable → prefer non-actionable, set confidence < 0.5

3. **Hints section** in user message (when hints array is non-empty):
   ```
   Metadata hints: has_calendar_attachment, from_noreply_address
   ```

### `packages/ai-email/src/pipeline/intentClassifier.ts`
- Add optional `hints?: string[]` param to `classifyIntent`, pass through to `buildClassificationPrompt`

### `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`
- In the LLM path (after pre-classifier returns null), build hints from metadata:
  - `contentTypes` includes text/calendar → `"has_calendar_attachment"`
  - `listUnsubscribe` truthy → `"has_unsubscribe_header"`
  - `listId` truthy → `"from_mailing_list"`
  - `from` matches no-reply pattern → `"from_noreply_address"`
- Pass hints to `classifyIntent`

> **Note**: Hints can appear even when the pre-classifier didn't fire — e.g., a `no-reply-admin@` address that doesn't match the exact regex but is still worth noting to the LLM.

---

## Phase 4: Conservative Gmail Label Filtering (Optional, Default OFF)

### `packages/email-integrations/src/config.ts`

Add to `EmailIntegrationsConfig` (NOT in aiEmailConfig — this is provider-specific):
```typescript
ingestionFilters?: {
    hardExcludeLabels: string[];  // default: ["SPAM", "TRASH"]
    softExcludeLabels: string[];  // default: [] (OFF)
};
```

### `packages/email-integrations/src/workers/emailIngestWorker.ts`

Add `ingestionFilters?` to `EmailIngestWorkerConfig` interface. Read the config and compute combined `excludedLabels = [...hardExcludeLabels, ...softExcludeLabels]`. Pass to `fetchHistorySince`.

### `apps/base-app/src/config/setupWorkers.ts`

Wire `ingestionFilters` from the email integrations config into the worker config when constructing the ingest worker.

### `packages/email-integrations/src/providers/gmail/historyFetcher.ts`

- Rename `isInboundMessage` → `shouldIngestMessage(labelIds, excludedLabels)`
- Logic: existing INBOX/SENT/DRAFT checks AND `!labelIds.some(l => excludedLabels.includes(l))`
- Update `fetchHistorySince` to accept optional `excludedLabels` param
- Default `excludedLabels` to `["SPAM", "TRASH"]` when not provided

> **Behavior change note**: The current `isInboundMessage` only checks `INBOX && !SENT && !DRAFT` — it does NOT explicitly exclude `SPAM` or `TRASH`. Gmail's history API can include spam-labeled messages that are also in INBOX. Adding `SPAM`/`TRASH` as hard-excludes is a deliberate behavioral change that tightens ingestion.

**Defaults**: Only SPAM + TRASH are hard-excluded. `softExcludeLabels` is empty (OFF). Users can opt-in to excluding `CATEGORY_PROMOTIONS`, `CATEGORY_SOCIAL`, etc. if they choose — but the system does NOT do this by default.

---

## Implementation Order

1. **Phase 1** — new intents + config form updates (unblocks everything)
2. **Phase 2** — metadata + pre-classifier (main filtering mechanism)
3. **Phase 3** — improved prompt + hints (catches what pre-classifier misses)
4. **Phase 4** — Gmail label filtering (optional safety net)

---

## Files to Modify

| File | Phase |
|------|-------|
| `packages/helpers/src/types/aiEmailTypes.ts` | 1 |
| `apps/base-app/src/data/config/aiEmailConfig.ts` | 1 |
| `apps/base-app/src/data/config/aiEmailDrafts.ts` | 1, 2 |
| `packages/email-integrations/src/providers/gmail/messageNormalizer.ts` | 2 |
| `apps/base-app/src/data/models/IncomingEmail.model.ts` | 2 |
| `packages/ai-email/src/pipeline/preClassifier.ts` (new) | 2 |
| `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | 2, 3 |
| `apps/base-app/src/data/models/AiEmailDraft.model.ts` | 2 |
| `packages/ai-email/src/__tests__/preClassifier.test.ts` (new) | 2 |
| `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts` | 2 |
| `packages/ai-email/src/prompts/classificationPrompt.ts` | 3 |
| `packages/ai-email/src/pipeline/intentClassifier.ts` | 3 |
| `packages/email-integrations/src/config.ts` | 4 |
| `packages/email-integrations/src/providers/gmail/historyFetcher.ts` | 4 |
| `packages/email-integrations/src/workers/emailIngestWorker.ts` | 4 |
| `apps/base-app/src/config/setupWorkers.ts` | 4 |

---

## Verification

1. **Phase 1**: `AiIntentValues` includes new values, `skipIntents` has 5 entries, all 3 form sections in `aiEmailDrafts.ts` show 14 intent options, existing tests pass
2. **Phase 2**: Send test emails (calendar invite with .ics, newsletter with List-Unsubscribe, no-reply sender) → verify `preClassified: true` and `preClassifyRule` in aiEmailDrafts, status "skipped", no LLM call logged in audit, `llmTokensUsed`/`llmProvider`/`llmModel` are null. Verify `readFull` admin view shows `preClassified` and `preClassifyRule` fields. Run orchestrator tests to confirm pre-classified branch behavior.
3. **Phase 3**: Send ambiguous emails (vendor pitch disguised as inquiry, marketing email without List-* headers) → verify correct classification with intent definitions and hints helping
4. **Phase 4**: Toggle `softExcludeLabels` to include CATEGORY_PROMOTIONS → verify those emails stop appearing in incomingEmails. Toggle back to empty → they reappear. Verify SPAM/TRASH are always excluded regardless of config.
