# @moix197/ai-email

AI email classification and draft generation pipeline. Processes incoming emails through intent classification, context assembly, and draft generation using an LLM backend (DeepSeek-compatible OpenAI API).

---

## Exports

Two entry points:

| Import path | Use case |
|---|---|
| `@moix197/ai-email` | Types only — safe in client and server |
| `@moix197/ai-email/server` | Pipeline workers, orchestrator, LLM client — **server only** |

Never import `@moix197/ai-email/server` in client components.

---

## Pipeline Overview

Each incoming email goes through four sequential stages, each backed by a BullMQ queue job:

```
Ingest → [classify] → [build-context] → [generate-draft] → [validate]
```

1. **Pre-classify** (deterministic, no LLM) — checks content type, list headers, and sender pattern. If matched and intent is in `skipIntents`, the draft is written as `skipped` immediately and no further jobs are enqueued.
2. **Classify** — LLM classifies intent, confidence, and detected language. If intent is in `skipIntents`, stops here.
3. **Build context** — assembles tenant-scoped data snapshot (thread history, contact info, config categories).
4. **Generate draft** — LLM writes a reply draft with summary and suggested actions.
5. **Validate** — checks draft against tenant policy rules before marking it `ready`.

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

**Skipped by default** (`skipIntents`): `spam`, `vendor_outreach`, `calendar_invite`, `newsletter`, `unrelated`

---

## Configuration

Set at startup via `setupAiEmail()` in `apps/base-app/src/config/setupAiEmail.ts`. Two config shapes:

**`AiEmailConfig`** — LLM connection and limits:

| Field | Description |
|---|---|
| `enabled` | Master on/off switch |
| `apiKey` | LLM provider API key |
| `baseUrl` | OpenAI-compatible base URL |
| `classificationModel` | Model for intent classification |
| `draftModel` | Model for draft generation |
| `confidenceThreshold` | Minimum confidence to auto-draft |
| `maxBodyChars` | Max email body characters to pass to LLM |
| `maxItemsPerCategory` | Max context items per category |
| `maxCharsPerItem` | Max chars per context item |
| `maxDraftRetries` | Retry attempts on LLM failure |
| `rateLimitMax` / `rateLimitDuration` | Rate limiting for LLM calls |

**`AiEmailPipelineConfig`** — routing and tone (sourced from `aiEmailConfig.ts`):

| Field | Description |
|---|---|
| `autoDraftIntents` | Intents that proceed to draft generation automatically |
| `skipIntents` | Intents that stop processing after classification |
| `contextCategories` | Per-category context fields to include per intent |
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

Tests live in `src/__tests__/`. All DB dependencies are injected and replaced with `vi.fn()` in tests — no real DB or LLM calls.

Key test files:

| File | Covers |
|---|---|
| `preClassifier.test.ts` | All pre-classifier rules, edge cases, priority |
| `pipelineOrchestrator.test.ts` | Pre-classified skip path, LLM path, idempotency |
| `intentClassifier.test.ts` | LLM classification, hint passing |
| `classificationPrompt.test.ts` | Prompt structure, hint injection |
| `draftGenerator.test.ts` | Draft generation output shape |
| `contextBuilder.test.ts` | Context assembly |
| `policyValidator.test.ts` | Draft policy validation |
