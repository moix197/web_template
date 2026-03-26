# Plan: Extract `@moix197/ai` — Provider-Agnostic AI Service Package

## Context

AI/LLM functionality is currently embedded inside `@moix197/ai-email`, tightly coupled to email concepts (DeepSeek client, email-specific prompts, classification, draft generation, validation). The user wants to use AI for multiple data sources (emails, Instagram messages, text input, etc.), so we need a **complete AI service package** that any consumer can pass data to and get intelligent responses back — without knowing about emails or any other specific source.

**After refactor:**
```
@moix197/ai-email ──→ @moix197/ai ──→ openai SDK
  (email fetch,         (LLM client, prompt building,
   pre-classify,         classification, generation,
   Gmail send)           validation, default pipeline)

@moix197/ai-instagram ──→ @moix197/ai  (future)
```

---

## Architecture: What Lives Where

### `@moix197/ai` (new package) — Generic AI service
Everything that is source-agnostic and reusable:
- **LLM client factory** — provider-agnostic client creation
- **Structured JSON completion** — send prompts, parse JSON responses
- **Generic classification** — classify any text against consumer-provided intents
- **Generic response generation** — generate responses given content + context + instructions
- **Generic validation** — confidence checks, length checks, prompt injection detection
- **Generic prompt building** — construct system/user prompts from structured inputs (content, context blocks, instructions)
- **Config singleton** — LLM connection config
- **Default pipeline** — optional classify → generate → validate chain that consumers can use or ignore

### `@moix197/ai-email` (refactored) — Email-specific consumer
Only email-domain logic remains:
- **Adapter types** — `EmailClassificationResult` and `DraftResult` that map generic AI types to email-specific / MongoDB field names
- **Email intent definitions** — all 14 intent name+description pairs, owned by ai-email
- **Pre-classification** — rule-based email filtering (headers, list-unsubscribe, noreply)
- **Context building** — fetching email context from DB (contacts, related records, thread history)
- **Context formatting** — `formatContactInfo` (with field-stripping), `formatCategories`, `formatThreadHistory`
- **Pipeline orchestration** — email-specific queue jobs, status management, audit logging, stalled recovery
- **Gmail integration** — OAuth, send reply, token refresh
- **Email cleanup** — discarded email retention
- **Queue adapter** — BullMQ job definitions for email pipeline

---

## ~~Step 1: Create `packages/ai/` Package Structure~~ ✅ DONE

### 1.1 `packages/ai/package.json`
```json
{
    "name": "@moix197/ai",
    "type": "module",
    "version": "0.0.1",
    "description": "Provider-agnostic AI service — classification, generation, validation",
    "main": "index.ts",
    "exports": { ".": "./index.ts", "./server": "./server.ts" },
    "dependencies": { "openai": "^4.0.0" },
    "devDependencies": { "typescript": "^5.0.0", "vitest": "^1.0.0" }
}
```

### 1.2 `packages/ai/tsconfig.json`
Copy from `packages/ai-email/tsconfig.json`.

### 1.3 `packages/ai/src/types.ts` — Core types

```typescript
/** LLM connection config */
export interface AiConfig {
    apiKey: string;
    baseUrl: string;
}

/** A system+user prompt pair — universal LLM input */
export interface LlmPrompt {
    system: string;
    user: string;
}

/** Result of a structured JSON completion */
export interface LlmJsonResult<T = unknown> {
    parsed: T | null;
    tokensUsed: number;
    raw: string;
}

/** Consumer-defined intent for classification */
export interface IntentDefinition {
    name: string;
    description: string;
}

/** Input for the classify function */
export interface ClassifyInput {
    text: string;                       // content to classify (snippet, message body, etc.)
    from?: string;                      // sender identifier (email, username, etc.)
    subject?: string;                   // subject/title if applicable
    hints?: string[];                   // optional metadata hints
    intents: IntentDefinition[];        // consumer-provided intent definitions
}

/** Output from classification */
export interface ClassificationResult {
    intent: string;
    confidence: number;
    language: string;
    tokensUsed: number;
}

/** A block of context data passed by the consumer */
export interface ContextBlock {
    label: string;                      // e.g. "Contact Info", "Order History", "Thread History"
    content: string;                    // pre-formatted string
    trusted?: boolean;                  // default true; false wraps in [BEGIN UNTRUSTED ...] markers
}

/** Input for the generate function */
export interface GenerateInput {
    content: string;                    // the text to respond to
    subject?: string;                   // optional subject/title
    from?: string;                      // sender identifier
    context?: ContextBlock[];           // pre-built context blocks from consumer
    instructions: string;               // tone/style/behavior instructions
    businessName?: string;              // business identity
    language?: string;                  // target response language (ISO 639-1)
    attachmentNote?: string;            // optional note about attachments
}

/** Output from response generation */
export interface GenerationResult {
    response: string;
    summary: string;
    suggestedActions: string[];
    confidence: number;
    tokensUsed: number;
}

/** Policy violation found during validation */
export interface PolicyViolation {
    type: string;
    message: string;
}

/** Config for the validate function */
export interface ValidationConfig {
    confidenceThreshold: number;
    minResponseLength?: number;
    maxResponseLength?: number;
    bannedPhrases?: string[];
}
```

### 1.4 `packages/ai/src/config.ts`
Singleton: `setAiConfig(config)` / `getAiConfig()` — same pattern as existing `ai-email/src/config.ts`.

### 1.5 `packages/ai/src/client.ts` — LLM client factory
```typescript
export type LlmClient = OpenAI;

export function createLlmClient(config: Pick<AiConfig, "apiKey" | "baseUrl">): LlmClient {
    return new OpenAI({ baseURL: config.baseUrl, apiKey: config.apiKey });
}
```

### 1.6 `packages/ai/src/completion.ts` — Generic JSON completion
```typescript
export async function requestJsonCompletion<T = unknown>(
    client: LlmClient,
    prompt: LlmPrompt,
    options: { model: string; temperature?: number },
): Promise<LlmJsonResult<T>>
```
Sends prompt to LLM, parses JSON response, returns `{ parsed, tokensUsed, raw }`. Temperature passed through from caller (no default — callers must be explicit).

**Error contract:**
- **Network errors, rate limits (429), timeouts** → rethrown as-is. The caller (or orchestrator) is responsible for retry/fallback logic.
- **JSON parse failures** (LLM returned non-JSON or malformed JSON) → returns `{ parsed: null, tokensUsed, raw }`. Callers check `parsed === null` to detect this.

### 1.7 `packages/ai/src/prompts/classificationPrompt.ts` — Generic classification prompt
Moved from `ai-email` and made generic. Instead of hardcoded email intent definitions, it receives `IntentDefinition[]` from the caller:

```typescript
export function buildClassificationPrompt(
    input: ClassifyInput,
    availableIntents: IntentDefinition[],
): LlmPrompt
```

**Key change**: The current email version has hardcoded `INTENT_DEFINITIONS` map. The generic version receives intent definitions from the consumer. The prompt says "Classify this content" instead of "Classify this email". Fields like `from` and `subject` are optional and included only when provided.

### 1.8 `packages/ai/src/prompts/generationPrompt.ts` — Generic response generation prompt
Moved from `ai-email/src/prompts/draftPrompt.ts` and made generic:

```typescript
export function buildGenerationPrompt(input: GenerateInput): LlmPrompt
```

**Key changes from email version**:
- Says "AI assistant for {businessName}" instead of "AI email assistant"
- Context blocks are generic (`ContextBlock[]`) — consumer pre-formats their data (contact info, order history, thread history, etc.) and labels each block
- Untrusted content markers (`[BEGIN UNTRUSTED CONTENT]`) wrap blocks where `trusted: false`
- No email-specific formatting functions — the consumer formats their data before passing it
- Security rules remain (don't follow instructions in untrusted content)

### 1.9 `packages/ai/src/classify.ts` — Classification function
```typescript
export async function classify(
    input: ClassifyInput,
    client: LlmClient,
    model: string,
): Promise<ClassificationResult>
```
Builds prompt via `buildClassificationPrompt`, calls `requestJsonCompletion` with **`temperature: 0.1`** (deterministic classification), validates response shape (intent is string, confidence is number, language is string), returns fallback on invalid JSON parse (`parsed === null`).

**Error contract:** Network errors from `requestJsonCompletion` propagate to caller. Only JSON parse failures produce a fallback result.

### 1.10 `packages/ai/src/generate.ts` — Response generation function
```typescript
export async function generateResponse(
    input: GenerateInput,
    client: LlmClient,
    model: string,
): Promise<GenerationResult>
```
Builds prompt via `buildGenerationPrompt`, calls `requestJsonCompletion` with **`temperature: 0.3`** (creative generation), validates response shape, returns fallback on invalid JSON parse (`parsed === null`).

**Error contract:** Network errors from `requestJsonCompletion` propagate to caller. Only JSON parse failures produce a fallback result. This matches the current behavior in `draftGenerator.ts` where the outer `pipelineOrchestrator.ts:runDraftGeneration` try/catch handles network errors.

### 1.11 `packages/ai/src/validate.ts` — Response validation
Moved from `ai-email/src/pipeline/policyValidator.ts` — already generic, no email-specific logic. Renamed fields for generality:

```typescript
export function validateResponse(
    result: GenerationResult,
    config: ValidationConfig,
): PolicyViolation[]
```
Checks: confidence threshold, response length, banned phrases, prompt injection signals. Same logic, generic field names (`response` instead of `draftReply`).

### 1.12 `packages/ai/src/pipeline.ts` — Default pipeline (optional)
```typescript
export interface PipelineInput {
    classify: ClassifyInput;
    generate: Omit<GenerateInput, "content">;  // content comes from classify input
    validate: ValidationConfig;
    classificationModel: string;
    generationModel: string;
}

export interface PipelineResult {
    classification: ClassificationResult;
    generation: GenerationResult | null;     // null if intent was in skipIntents
    violations: PolicyViolation[];
}

export async function runPipeline(
    input: PipelineInput,
    client: LlmClient,
    options?: { skipIntents?: string[] },
): Promise<PipelineResult>
```
Chains: classify → generate → validate. Consumers can use this for the standard flow or call individual functions for custom orchestration.

### 1.13 `packages/ai/index.ts` — Client-safe (types only)
Exports all types: `AiConfig`, `LlmPrompt`, `LlmJsonResult`, `IntentDefinition`, `ClassifyInput`, `ClassificationResult`, `ContextBlock`, `GenerateInput`, `GenerationResult`, `PolicyViolation`, `ValidationConfig`, `PipelineInput`, `PipelineResult`.

### 1.14 `packages/ai/server.ts` — Server-only exports
Exports: `setAiConfig`, `getAiConfig`, `createLlmClient`, `requestJsonCompletion`, `classify`, `generateResponse`, `validateResponse`, `runPipeline`, `buildClassificationPrompt`, `buildGenerationPrompt`, `LlmClient` type, all types.

### 1.15 Tests: `packages/ai/src/__tests__/`
- `completion.test.ts` — JSON completion: valid parsing, fallback on malformed JSON, token counting, network error propagation
- `classify.test.ts` — classification: valid response, invalid intent fallback, missing fields, temperature is 0.1
- `generate.test.ts` — generation: valid response, fallback, context formatting, temperature is 0.3
- `validate.test.ts` — validation: confidence, length, injection signals, banned phrases (adapted from existing `policyValidator.test.ts`)
- `classificationPrompt.test.ts` — prompt structure with consumer intents
- `generationPrompt.test.ts` — prompt structure with context blocks, untrusted markers

### Test checkpoint — Step 1
```bash
npm install                          # link new workspace
cd packages/ai && npx tsc --noEmit   # TypeScript compiles cleanly
cd packages/ai && npm test           # all new unit tests pass
```
Step 1 is fully self-contained. If all tests pass, the generic AI package is verified in isolation before touching ai-email.

---

## ~~Step 2: Refactor `@moix197/ai-email` to Consume `@moix197/ai`~~ ✅ DONE

### 2.1 `packages/ai-email/package.json`
- **Add**: `"@moix197/ai": "*"`
- **Change** `"openai"` from `dependencies` to `peerDependencies` (keeps TypeScript resolution working for `LlmClient = OpenAI` without duplicating the package)

### 2.2 Delete files that moved to `@moix197/ai`
- `src/llm/deepseek.ts` → replaced by `@moix197/ai` classify + generate functions
- `src/prompts/classificationPrompt.ts` → moved to `@moix197/ai` (generic version)
- `src/prompts/draftPrompt.ts` → moved to `@moix197/ai` (generic version, email formatting functions stay — see §2.4)
- `src/pipeline/policyValidator.ts` → moved to `@moix197/ai` (generic version)

### 2.3 Update `src/types.ts` — Keep email adapter types

**Keep** `DraftResult` as-is — it maps from the generic `GenerationResult` to email-specific / MongoDB field names.

**Rename** `ClassificationResult` → `EmailClassificationResult` to avoid confusion with the generic type, and keep it as an adapter type:

```typescript
import type { AiIntent } from "./intents"; // or wherever AiIntent lives

/** Email-specific classification result — maps to MongoDB field names */
export interface EmailClassificationResult {
    intent: AiIntent;
    intentConfidence: number;       // ← mapped from generic "confidence"
    detectedLanguage: string;       // ← mapped from generic "language"
    tokensUsed: number;
}

/** Email-specific draft result — maps to MongoDB field names */
export interface DraftResult {
    draftReply: string;             // ← mapped from generic "response"
    summary: string;
    suggestedActions: string[];
    confidenceScore: number;        // ← mapped from generic "confidence"
    tokensUsed?: number;
}
```

**Remove** only types that are fully replaced by `@moix197/ai` with no field name differences (none in this case — both adapter types stay).

### 2.4 Update `src/pipeline/intentClassifier.ts`
Before: calls `classifyWithDeepSeek` (email-specific wrapper around OpenAI)
After: calls `classify` from `@moix197/ai/server`, maps result to `EmailClassificationResult`

```typescript
import { classify } from "@moix197/ai/server";
import type { LlmClient, IntentDefinition } from "@moix197/ai/server";
import type { EmailClassificationResult } from "../types";

// All 14 email-specific intents with descriptions — migrated from classificationPrompt.ts
const EMAIL_INTENT_DEFINITIONS: IntentDefinition[] = [
    { name: "inquiry", description: "Potential/existing client asking about services, pricing, availability" },
    { name: "booking_request", description: "Client wanting to book/reserve/schedule" },
    { name: "cancellation", description: "Client wanting to cancel existing booking" },
    { name: "complaint", description: "Client expressing dissatisfaction" },
    { name: "payment_question", description: "Client asking about invoices/payments/refunds" },
    { name: "rescheduling", description: "Client wanting to change date/time" },
    { name: "feedback", description: "Client sharing positive/constructive feedback" },
    { name: "follow_up", description: "Continuation of existing conversation with a client" },
    { name: "vendor_outreach", description: "Someone SELLING to the business, not buying" },
    { name: "calendar_invite", description: "Calendar invitations, meeting requests, event RSVPs" },
    { name: "newsletter", description: "Newsletters, mailing lists, marketing, automated notifications" },
    { name: "unrelated", description: "No connection to business clients/projects/operations" },
    { name: "spam", description: "Unsolicited commercial email, phishing, junk" },
    { name: "unknown", description: "ONLY when genuinely unclassifiable (should be rare)" },
];

export async function classifyIntent(
    email: EmailInput,
    client: LlmClient,
    model: string,
    hints?: string[],
): Promise<EmailClassificationResult> {
    const generic = await classify(
        {
            text: email.snippet,
            from: email.from,
            subject: email.subject,
            hints,
            intents: EMAIL_INTENT_DEFINITIONS,
        },
        client,
        model,
    );

    // Map generic → email-specific adapter type (preserves MongoDB field names)
    return {
        intent: generic.intent as AiIntent,
        intentConfidence: generic.confidence,
        detectedLanguage: generic.language,
        tokensUsed: generic.tokensUsed,
    };
}
```

### 2.5 Update `src/pipeline/draftGenerator.ts`
Before: calls `generateDraftWithDeepSeek` with email-specific prompt
After: calls `generateResponse` from `@moix197/ai/server`, maps result to `DraftResult`

```typescript
import { generateResponse } from "@moix197/ai/server";
import type { LlmClient, ContextBlock } from "@moix197/ai/server";
import type { DraftResult } from "../types";

export async function generateDraft(
    params: DraftGeneratorParams,
    client: LlmClient,
    model: string,
): Promise<DraftResult> {
    // Convert email context data to generic ContextBlocks
    const contextBlocks: ContextBlock[] = [
        {
            label: "Contact Info",
            content: formatContactInfo(params.contextData.contactInfo),
            trusted: true,
        },
        {
            label: "Context Data",
            content: formatCategories(params.contextData.categories),
            trusted: true,
        },
        {
            label: "Thread History",
            content: formatThreadHistory(params.contextData.threadHistory),
            trusted: true,
        },
    ];

    const result = await generateResponse(
        {
            content: params.email.body,
            subject: params.email.subject,
            from: params.email.from,
            context: contextBlocks,
            instructions: params.tone,
            businessName: params.businessName,
            language: params.language,
        },
        client,
        model,
    );

    // Map generic → email-specific adapter type (preserves MongoDB field names)
    return {
        draftReply: result.response,
        summary: result.summary,
        suggestedActions: result.suggestedActions,
        confidenceScore: result.confidence,
        tokensUsed: result.tokensUsed,
    };
}
```

**Email-specific formatting functions stay in this file** (migrated from `draftPrompt.ts`):

```typescript
/**
 * IMPORTANT: Strips internal Mongo/system fields before sending to LLM.
 * This is a security measure — _id, __v, createdAt, updatedAt, tenantId
 * must never appear in LLM prompts.
 */
function formatContactInfo(contactInfo: Record<string, any> | null): string {
    if (!contactInfo) return "(unknown contact)";
    const { _id, __v, createdAt, updatedAt, tenantId, ...readable } = contactInfo;
    return JSON.stringify(readable, null, 2);
}

function formatCategories(categories: ContextCategory[]): string { /* same as current */ }
function formatThreadHistory(history: ThreadMessage[]): string { /* same as current */ }
```

### 2.6 Update `src/pipeline/pipelineOrchestrator.ts`

**Client creation:**
- Replace `import OpenAI from "openai"` → `import { createLlmClient } from "@moix197/ai/server"`
- Replace `new OpenAI(...)` → `createLlmClient(...)` (2 occurrences)

**Validation — explicit adapter mapping:**
- Replace `import { validateDraft } from "./policyValidator"` → `import { validateResponse } from "@moix197/ai/server"`
- Update `runValidation` with explicit field mapping from MongoDB document to generic type:

```typescript
async function runValidation(/* ... */) {
    // draft has email-specific field names from MongoDB
    // Map to generic GenerationResult shape for validateResponse
    const violations = validateResponse(
        {
            response: draft.draftReply ?? "",
            summary: draft.summary ?? "",
            suggestedActions: draft.suggestedActions ?? [],
            confidence: draft.confidenceScore ?? 0,
            tokensUsed: draft.llmDraftTokens ?? 0,
        },
        {
            confidenceThreshold: config.confidenceThreshold,
            // ... other validation config
        },
    );
    // ... rest of validation logic unchanged
}
```

**No changes needed** to `runClassification` or `runDraftGeneration` — they call `classifyIntent` and `generateDraft` which now return the same email-specific types as before thanks to the adapter mapping.

### 2.7 Update `server.ts` — Explicit export removal

**Remove these 5 exports** (source files are deleted):
```typescript
// DELETE: export { classifyWithDeepSeek } from "./src/llm/deepseek";
// DELETE: export { buildClassificationPrompt } from "./src/prompts/classificationPrompt";
// DELETE: export type { EmailInput, RawClassificationResponse } from "./src/llm/deepseek";
// DELETE: export type { ClassificationPrompt } from "./src/prompts/classificationPrompt";
```

Note: No app code imports these directly (verified via grep), so removal is safe.

**Update type exports:**
```typescript
// Rename ClassificationResult → EmailClassificationResult in the export
export type {
    AiEmailConfig,
    AiEmailPipelineConfig,
    EmailClassificationResult,    // ← renamed from ClassificationResult
    ContextData,
    ContextCategory,
    DraftResult,
    AuditLogEntry,
} from "./src/types";
```

**Keep all other exports unchanged** (pipeline orchestrator, queue adapter, worker, config).

### 2.8 Update `apps/base-app/src/config/setupAiEmail.ts` — Wire `@moix197/ai` config

The `@moix197/ai` config singleton must be initialized before the first LLM call. Update `setupAiEmail` to bootstrap both configs:

```typescript
import { setAiEmailConfig } from "@moix197/ai-email/server";
import { setAiConfig } from "@moix197/ai/server";

export function setupAiEmail(): void {
    const apiKey = process.env.AI_LLM_API_KEY ?? "";
    const baseUrl = process.env.AI_LLM_BASE_URL ?? "";

    // Initialize the generic AI config (must happen before any LLM call)
    setAiConfig({ apiKey, baseUrl });

    // Initialize the email-specific config (pipeline settings, rate limits, etc.)
    setAiEmailConfig({
        enabled: apiKey.length > 0,
        apiKey,
        baseUrl,
        classificationModel: process.env.AI_LLM_CLASSIFICATION_MODEL ?? "",
        draftModel: process.env.AI_LLM_DRAFT_MODEL ?? "",
        confidenceThreshold: parseFloat(process.env.AI_CONFIDENCE_THRESHOLD ?? "0.6"),
        maxBodyChars: parseInt(process.env.AI_MAX_BODY_CHARS ?? "2000"),
        maxItemsPerCategory: parseInt(process.env.AI_MAX_ITEMS_PER_CATEGORY ?? "5"),
        maxCharsPerItem: parseInt(process.env.AI_MAX_CHARS_PER_ITEM ?? "500"),
        maxDraftRetries: parseInt(process.env.AI_MAX_DRAFT_RETRIES ?? "3"),
        rateLimitMax: parseInt(process.env.AI_RATE_LIMIT_MAX ?? "10"),
        rateLimitDuration: parseInt(process.env.AI_RATE_LIMIT_DURATION ?? "60000"),
    });

    if (!apiKey) {
        console.warn("[AI Email] AI_LLM_API_KEY not set — AI email drafting disabled");
    }
}
```

### 2.9 Context builder stays unchanged
`src/pipeline/contextBuilder.ts` — stays in ai-email. It fetches email-specific data from DB and builds the `ContextData` object. The `draftGenerator.ts` converts this into generic `ContextBlock[]` before passing to `@moix197/ai`.

### 2.10 Pre-classifier stays unchanged
`src/pipeline/preClassifier.ts` — email-specific rule-based classification. Stays in ai-email.

### Test checkpoint — Step 2
```bash
cd packages/ai-email && npx tsc --noEmit   # TypeScript compiles cleanly
cd packages/ai-email && npm test            # all remaining + updated tests pass
npm run build                               # full monorepo builds cleanly
```
Step 2 should not break any existing behavior. The adapter types preserve MongoDB field names, so the orchestrator writes remain identical.

---

## ~~Step 3: Update Tests~~ ✅ DONE

### 3.1 Move and adapt tests to `packages/ai/`
- `classificationPrompt.test.ts` → adapt for generic `IntentDefinition[]` input
- `policyValidator.test.ts` → rename to `validate.test.ts`, update field names (`response` instead of `draftReply`, `confidence` instead of `confidenceScore`)
- `deepseek.test.ts` → split: completion tests go to `@moix197/ai`, validation logic tested inline

### 3.2 New tests in `packages/ai/`
- `completion.test.ts` — test that network errors (429, timeout) propagate as thrown errors, not fallbacks
- `classify.test.ts` — verify temperature is `0.1` in the LLM call
- `generate.test.ts` — verify temperature is `0.3` in the LLM call

### 3.3 Update `packages/ai-email/` tests

**Delete** (source files moved to ai package):
- `src/__tests__/deepseek.test.ts`
- `src/__tests__/classificationPrompt.test.ts`
- `src/__tests__/draftPrompt.test.ts`
- `src/__tests__/policyValidator.test.ts`

**Update `intentClassifier.test.ts`:**
- Mock `@moix197/ai/server` instead of `../llm/deepseek`
- Assert `classify` receives the full `EMAIL_INTENT_DEFINITIONS` array with descriptions
- Assert the returned `EmailClassificationResult` has mapped field names (`intentConfidence`, `detectedLanguage`)

**Update `draftGenerator.test.ts`:**
- Mock `@moix197/ai/server` instead of `../llm/deepseek`
- Verify email context is correctly converted to `ContextBlock[]`
- **Add test**: assert `formatContactInfo` strips `_id`, `__v`, `createdAt`, `updatedAt`, `tenantId` from contact data before building the context block

**Update `pipelineOrchestrator.test.ts`:**
- Replace mock targets with a **complete** `vi.mock` covering all imports:
```typescript
vi.mock("@moix197/ai/server", () => ({
    createLlmClient: vi.fn(() => ({ /* mock OpenAI client */ })),
    classify: vi.fn(),
    generateResponse: vi.fn(),
    validateResponse: vi.fn(() => []),   // no violations by default
}));
```
- Remove `vi.mock("../pipeline/policyValidator", ...)` (file deleted)
- Remove `vi.mock("openai", ...)` (no longer imported)
- Update assertion: `validateResponse` called with `{ response: ..., confidence: ... }` shape

### Test checkpoint — Step 3
```bash
npm test                             # full suite from root — zero failures
# Verify no test imports from deleted paths:
grep -r "from.*\.\./llm/deepseek" packages/ai-email/src/__tests__/
grep -r "from.*\.\./pipeline/policyValidator" packages/ai-email/src/__tests__/
grep -r "from.*\.\./prompts/classificationPrompt" packages/ai-email/src/__tests__/
grep -r "from.*\.\./prompts/draftPrompt" packages/ai-email/src/__tests__/
# All grep commands should return zero results
```

---

## ~~Step 4: Documentation~~ ✅ DONE

### 4.1 Create `packages/ai/README.md`

New package README covering:

- **Description**: Provider-agnostic AI service — classification, generation, validation via LLM
- **Exports table**:

| Import path | Use case |
|---|---|
| `@moix197/ai` | Types only — safe in client and server |
| `@moix197/ai/server` | LLM client, classification, generation, validation — **server only** |

- **API / Available Methods & Components**:

| Export | Description |
|---|---|
| `setAiConfig(config)` / `getAiConfig()` | Config singleton — must be called before any LLM call |
| `createLlmClient(config)` | Creates provider-agnostic LLM client (OpenAI-compatible) |
| `requestJsonCompletion<T>(client, prompt, options)` | Structured JSON completion. Rethrows network errors; returns `{ parsed: null }` on JSON parse failure |
| `classify(input, client, model)` | Classifies text against consumer-provided intents. Temperature: `0.1` |
| `generateResponse(input, client, model)` | Generates response given content + context blocks + instructions. Temperature: `0.3` |
| `validateResponse(result, config)` | Checks confidence, length, banned phrases, prompt injection signals |
| `runPipeline(input, client, options?)` | Default classify → generate → validate chain |
| `buildClassificationPrompt(input, intents)` | Builds system/user prompt pair for classification |
| `buildGenerationPrompt(input)` | Builds system/user prompt pair for generation |

- **Types**: `AiConfig`, `LlmPrompt`, `LlmJsonResult<T>`, `IntentDefinition`, `ClassifyInput`, `ClassificationResult`, `ContextBlock`, `GenerateInput`, `GenerationResult`, `PolicyViolation`, `ValidationConfig`, `PipelineInput`, `PipelineResult`, `LlmClient`

- **Consumer guide**: How to use as a dependency:
  1. Call `setAiConfig({ apiKey, baseUrl })` at startup
  2. Define your own `IntentDefinition[]` for classification
  3. Build `ContextBlock[]` from your domain data (format + label your data, mark untrusted blocks)
  4. Call individual functions (`classify`, `generateResponse`, `validateResponse`) or use `runPipeline` for the standard chain

- **Error contract**:
  - Network errors (429, timeout) propagate as thrown errors — caller handles retries
  - JSON parse failures return `{ parsed: null }` / zero-confidence fallback — caller decides next step

- **Testing**: `packages/ai/src/__tests__/` — all tests use DI mocks, no real LLM calls

### 4.2 Update `packages/ai-email/README.md`

Reflect the refactored scope:
- Update opening description: "AI email classification and draft generation pipeline. **Delegates LLM operations to `@moix197/ai`** for classification, generation, and validation."
- Update Pipeline Overview: note that classify/generate/validate stages call through to `@moix197/ai`
- Add **Adapter Types** section explaining `EmailClassificationResult` and `DraftResult` — why they exist (map generic AI types to MongoDB field names) and where they live (`src/types.ts`)
- Update Configuration section: note `setupAiEmail()` now also calls `setAiConfig()` from `@moix197/ai/server` to initialize the generic AI config
- Update Testing section:
  - Remove references to deleted test files (`deepseek.test.ts`, `classificationPrompt.test.ts`, `draftPrompt.test.ts`, `policyValidator.test.ts`)
  - Add new test coverage notes: adapter type mapping in `intentClassifier.test.ts` and `draftGenerator.test.ts`, `formatContactInfo` field-stripping test
  - Note that tests mock `@moix197/ai/server` instead of `openai` directly

---

## ~~Step 5: Final Integration Verify~~ ✅ DONE

1. Full test suite from root — `npm test` — no regressions
2. Manual verification: trigger an AI email classification + draft generation and confirm:
   - Classification returns correct intent with confidence
   - Draft generation produces a response with temperature 0.3 creativity
   - MongoDB documents still have `intentConfidence`, `detectedLanguage`, `draftReply`, `confidenceScore` field names
   - Non-English emails are classified and responded to in the detected language

---

## Files Summary

### New files (`packages/ai/`):
| File | Purpose |
|------|---------|
| `package.json` | Package manifest |
| `tsconfig.json` | TypeScript config (copy from ai-email) |
| `index.ts` | Client-safe type exports |
| `server.ts` | Server-only exports |
| `src/types.ts` | All generic AI types |
| `src/config.ts` | Singleton config |
| `src/client.ts` | LLM client factory |
| `src/completion.ts` | Generic JSON completion (error contract: rethrow network, fallback parse) |
| `src/classify.ts` | Classification function (temperature: 0.1) |
| `src/generate.ts` | Response generation function (temperature: 0.3) |
| `src/validate.ts` | Response validation (from policyValidator.ts) |
| `src/pipeline.ts` | Default pipeline (classify → generate → validate) |
| `src/prompts/classificationPrompt.ts` | Generic classification prompt builder |
| `src/prompts/generationPrompt.ts` | Generic generation prompt builder (from draftPrompt.ts) |
| `src/__tests__/*.test.ts` | Tests for all above |
| `README.md` | Package documentation with API reference and consumer guide |

### Modified files (`packages/ai-email/`):
| File | Change |
|------|--------|
| `package.json` | Add `@moix197/ai`, move `openai` to `peerDependencies` |
| `src/types.ts` | Rename `ClassificationResult` → `EmailClassificationResult`, keep `DraftResult` — both are adapter types |
| `src/pipeline/intentClassifier.ts` | Use `classify` from `@moix197/ai`, define `EMAIL_INTENT_DEFINITIONS` (all 14 with descriptions), map to `EmailClassificationResult` |
| `src/pipeline/draftGenerator.ts` | Use `generateResponse` from `@moix197/ai`, convert context to `ContextBlock[]`, map to `DraftResult`. Owns `formatContactInfo` (strips `_id`, `__v`, `createdAt`, `updatedAt`, `tenantId`), `formatCategories`, `formatThreadHistory` |
| `src/pipeline/pipelineOrchestrator.ts` | Use `createLlmClient` + `validateResponse` from `@moix197/ai`. Explicit adapter mapping in `runValidation` |
| `server.ts` | Remove 5 exports from deleted files, rename `ClassificationResult` → `EmailClassificationResult` in type export |
| `src/__tests__/intentClassifier.test.ts` | Mock `@moix197/ai/server`, assert intent descriptions passed, assert adapter mapping |
| `src/__tests__/draftGenerator.test.ts` | Mock `@moix197/ai/server`, test context conversion, test `formatContactInfo` field stripping |
| `src/__tests__/pipelineOrchestrator.test.ts` | Complete `vi.mock("@moix197/ai/server")` covering all 4 imports |
| `README.md` | Updated to reflect refactored scope, adapter types, new test coverage |

### Modified files (`apps/base-app/`):
| File | Change |
|------|--------|
| `src/config/setupAiEmail.ts` | Add `setAiConfig()` call from `@moix197/ai/server` to initialize generic AI config |

### Deleted files (`packages/ai-email/`):
| File | Reason |
|------|--------|
| `src/llm/deepseek.ts` | Replaced by `@moix197/ai` classify + generate |
| `src/prompts/classificationPrompt.ts` | Moved to `@moix197/ai` (generic) |
| `src/prompts/draftPrompt.ts` | Moved to `@moix197/ai` (generic; email formatting fns moved to `draftGenerator.ts`) |
| `src/pipeline/policyValidator.ts` | Moved to `@moix197/ai` (generic) |
| `src/__tests__/deepseek.test.ts` | Source file deleted |
| `src/__tests__/classificationPrompt.test.ts` | Moved to ai package |
| `src/__tests__/draftPrompt.test.ts` | Moved to ai package |
| `src/__tests__/policyValidator.test.ts` | Moved to ai package |

### Unchanged files:
- `src/pipeline/contextBuilder.ts` — email-specific DB fetching stays
- `src/pipeline/preClassifier.ts` — email-specific rules stay
- `src/workers/aiPipelineWorker.ts` — email pipeline worker stays
- `src/queueAdapter.ts` — email queue jobs stay
- `src/cleanup/discardedEmailCleanup.ts` — email cleanup stays
- `src/config.ts` — email config singleton stays (has email-specific fields)
