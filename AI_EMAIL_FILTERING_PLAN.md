# Email Filtering & Classification Improvements

## Context
The AI email automation pipeline (Phase 2) is processing ALL inbox emails — including promotions, newsletters, calendar invites, and vendor cold outreach. Two problems: (1) irrelevant emails shouldn't even enter the pipeline, and (2) the AI misclassifies irrelevant emails as actionable intents and generates inappropriate draft responses (e.g., replying to a calendar invite as if it were a client inquiry).

**Relationship to AI_EMAIL_AUTOMATION_PHASE2_PLAN.md:** This work is NOT covered by Stages 3 or 4 of the Phase 2 plan. Stage 3 covers approval/sending flows, Stage 4 covers provider abstraction. The only tangential overlap is Stage 3 Session 3.3's `/regenerate` endpoint which lets users manually override misclassified intents — but that's a manual workaround, not a systemic fix. This filtering work should be completed **before Stage 3** to ensure draft quality is high before building approval/sending flows.

---

## Phase 1: Gmail Label Filtering (Ingestion Level)

**Goal**: Stop promotional, social, forum, and spam-labeled emails from entering the pipeline entirely.

Gmail automatically assigns category labels (`CATEGORY_PROMOTIONS`, `CATEGORY_SOCIAL`, `CATEGORY_UPDATES`, `CATEGORY_FORUMS`). These are already available in `labelIds` during history fetch.

### Changes

**`packages/email-integrations/src/providers/gmail/historyFetcher.ts`** (lines 6-12)
- Rename `isInboundMessage` → `shouldIngestMessage`, add `excludedLabels` param
- Default excluded: `["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_UPDATES", "CATEGORY_FORUMS", "SPAM", "TRASH"]`
- Logic: existing INBOX/SENT/DRAFT checks + `!labelIds.some(l => excludedLabels.includes(l))`
- Add `excludedLabels` option to `fetchHistorySince` signature, pass through to filter

**`packages/email-integrations/src/workers/emailIngestWorker.ts`**
- Pass `excludedLabels` from job config to `fetchHistorySince`

**`apps/base-app/src/data/config/aiEmailConfig.ts`**
- Add `excludedGmailLabels: string[]` field to `AiEmailConfigShape` with the defaults above
- This makes the filter configurable per deployment

---

## Phase 2: New Intent Types

**Goal**: Give the classifier proper categories for non-actionable emails.

**`packages/helpers/src/types/aiEmailTypes.ts`** (line 41, before `"unknown"`)
- Add: `"calendar_invite"`, `"newsletter"`, `"unrelated"`

**`apps/base-app/src/data/config/aiEmailConfig.ts`** (line 38)
- Update `skipIntents` to: `["spam", "vendor_outreach", "calendar_invite", "newsletter", "unrelated"]`

No other changes needed — `intentClassifier.ts` validates against `AiIntentValues` (auto-includes new values), and `pipelineOrchestrator.ts` line 240 already checks `skipIntents.includes(draft.intent)`.

---

## Phase 3: Improved Classification Prompt

**Goal**: Make the LLM actually use the new intents correctly by providing intent definitions and disambiguation rules.

**`packages/ai-email/src/prompts/classificationPrompt.ts`**

Rewrite the system prompt (lines 16-32) to include:

1. **Intent definitions** — each intent gets a one-line description so the LLM knows what it means:
   - `calendar_invite`: Calendar invitations, meeting requests, event RSVPs
   - `newsletter`: Newsletters, mailing lists, marketing content, automated notifications
   - `unrelated`: Emails with no connection to the business's clients/projects/operations
   - `vendor_outreach`: Someone SELLING to the business, not buying from it
   - `unknown`: Use only when email genuinely cannot be classified into any other category

2. **Disambiguation rules**:
   - When unsure between actionable and non-actionable → prefer non-actionable, set confidence < 0.5
   - `"unknown"` should be rare — prefer a specific non-actionable intent
   - Calendar keywords in subject (invite, RSVP, meeting, event) → `calendar_invite`
   - Bulk-sent content, digests, unsubscribe footers → `newsletter`

3. **Metadata hints** — add optional `hints?: string[]` to `EmailInput` interface, include in user message when present (e.g., `"has_calendar_attachment"`, `"from_noreply_address"`, `"has_unsubscribe_header"`)

---

## Phase 4: Pre-Classification Heuristics + Metadata Enrichment

**Goal**: Skip the LLM call entirely for emails that can be deterministically classified by structure, and provide hints for ambiguous ones.

### 4a. Extract additional metadata during normalization

**`packages/email-integrations/src/providers/gmail/messageNormalizer.ts`**
- Add to `NormalizedEmail.rawMetadata`:
  - `contentTypes: string[]` — all MIME types found in payload parts (reuse `traverse` pattern from `extractBody`)
  - `listUnsubscribe?: string` — value of `List-Unsubscribe` header (RFC 2369)
  - `listId?: string` — value of `List-Id` header
- Extract these during `normalizeMessage` using existing `getHeader` helper

**`apps/base-app/src/data/models/IncomingEmail.model.ts`**
- Add corresponding fields to `rawMetadata` subdocument schema

### 4b. Pre-classifier function

**New file: `packages/ai-email/src/pipeline/preClassifier.ts`**

Pure function: `preClassify(input) → { intent, confidence, language, preClassified: true } | null`

Heuristic rules (return first match):
1. `contentTypes` includes `text/calendar` → `calendar_invite` (confidence 0.95)
2. `listUnsubscribe` or `listId` header present → `newsletter` (confidence 0.90)
3. `from` matches `/no-?reply@|notifications?@|mailer-daemon@/i` → `newsletter` (confidence 0.85)
4. Otherwise → return `null` (proceed to LLM)

### 4c. Integration in orchestrator

**`packages/ai-email/src/pipeline/pipelineOrchestrator.ts`** (in `runClassification`, before line 177)
- Call `preClassify` with email metadata
- If result is non-null, use it directly instead of calling `classifyIntent`
- If null, build hints array from metadata and pass to `classifyIntent`

**`packages/ai-email/src/pipeline/intentClassifier.ts`**
- Update `classifyIntent` to accept optional `hints: string[]` and pass through to prompt builder

---

## Implementation Order

1. **Phase 2** (new intents) — smallest change, unblocks everything else
2. **Phase 3** (improved prompt) — immediate impact on classification quality
3. **Phase 1** (Gmail label filtering) — reduces pipeline volume
4. **Phase 4** (pre-classifier + metadata) — optimization layer, most complex

---

## Files to Modify

| File | Phase |
|------|-------|
| `packages/helpers/src/types/aiEmailTypes.ts` | 2 |
| `apps/base-app/src/data/config/aiEmailConfig.ts` | 1, 2 |
| `packages/ai-email/src/prompts/classificationPrompt.ts` | 3 |
| `packages/email-integrations/src/providers/gmail/historyFetcher.ts` | 1 |
| `packages/email-integrations/src/workers/emailIngestWorker.ts` | 1 |
| `packages/email-integrations/src/providers/gmail/messageNormalizer.ts` | 4 |
| `apps/base-app/src/data/models/IncomingEmail.model.ts` | 4 |
| `packages/ai-email/src/pipeline/preClassifier.ts` (new) | 4 |
| `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | 4 |
| `packages/ai-email/src/pipeline/intentClassifier.ts` | 4 |

---

## Verification

1. **Phase 2**: Check `AiIntentValues` includes new values, `skipIntents` updated in config
2. **Phase 3**: Send test emails (calendar invite, newsletter, vendor pitch) → verify correct classification in `aiEmailDrafts` collection
3. **Phase 1**: After deploy, monitor `incomingEmails` — promotional/social emails should stop appearing
4. **Phase 4**: Check `auditLog` entries for `preClassified` markers; verify calendar/newsletter emails skip LLM call
