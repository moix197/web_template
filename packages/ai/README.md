# @moix197/ai

Provider-agnostic AI service — classification, generation, and validation via LLM. Any consumer can define their own intents, format their own context, and get intelligent responses back without coupling to a specific domain (email, chat, etc.).

Built on the `openai` SDK v7 (`^7.0.0`).

---

## Exports

Two entry points:

| Import path | Use case |
|---|---|
| `@moix197/ai` | Types only — safe in client and server |
| `@moix197/ai/server` | LLM client, classification, generation, validation — **server only** |

Never import `@moix197/ai/server` in client components.

---

## API / Available Methods & Components

### Config

| Export | Description |
|---|---|
| `setAiConfig(config: AiConfig)` | Initialize the config singleton — must be called before any LLM call |
| `getAiConfig(): AiConfig` | Retrieve the current config |

### LLM Client

| Export | Description |
|---|---|
| `createLlmClient(config)` | Creates a provider-agnostic LLM client (OpenAI-compatible API) with a request timeout (`AI_LLM_TIMEOUT_MS`, default 30000) |
| `requestJsonCompletion(client, prompt, options)` | Sends a prompt to the LLM and parses a structured JSON response; `parsed` is `unknown` (unvalidated model output), so narrow it before use. Always sends `max_tokens = min(options.maxTokens, AI_LLM_MAX_OUTPUT_TOKENS)` (default 1500). Rethrows network errors (429, timeout); returns `{ parsed: null }` on JSON parse failure |
| `resolveMaxOutputTokens()` / `resolveLlmTimeoutMs()` | Read the env limits above (invalid/non-positive values → defaults `DEFAULT_MAX_OUTPUT_TOKENS` / `DEFAULT_LLM_TIMEOUT_MS`) |
| `resolveMaxInputChars(raw?)` / `promptChars(prompt)` | `AI_LLM_MAX_INPUT_CHARS` (integer `MIN_MAX_INPUT_CHARS`..`MAX_MAX_INPUT_CHARS`, else `DEFAULT_MAX_INPUT_CHARS` + warning) and the size it is compared with (`system.length + user.length`). `requestJsonCompletion` throws, without calling the provider, when a prompt is larger: callers fit their input first (see `@moix197/ai-email` `promptBudget.ts`) |

**Env limits**

| Variable | Default | Effect |
|---|---|---|
| `AI_LLM_MAX_OUTPUT_TOKENS` | `1500` | Hard cap on completion tokens per request (classification further capped at 256) |
| `AI_LLM_TIMEOUT_MS` | `30000` | Per-request HTTP timeout for the LLM client |
| `AI_LLM_MAX_INPUT_CHARS` | `40000` | Max prompt size per request in characters (system + user, range 8000..400000). Oversized prompts are refused before any provider call |

### AI Functions

| Export | Description |
|---|---|
| `classify(input, client, model)` | Classifies text against consumer-provided `IntentDefinition[]`. Temperature: `0.1`, max 256 output tokens. The text, `from` and `subject` go in one untrusted block (same markers, rule and neutralising as generation; `hints` stay outside it, so pass only caller-derived values). An intent outside the provided list → `unknown` (confidence 0); confidence clamped to 0..1 |
| `generateResponse(input, client, model)` | Generates a response given content + `ContextBlock[]` + instructions. Temperature: `0.3` |
| `validateResponse(result, config)` | Checks confidence threshold, response length, banned phrases, and prompt injection signals |
| `runPipeline(input, client, options?)` | Default classify → generate → validate chain. Optional `skipIntents` to short-circuit generation |

### Prompt Builders

| Export | Description |
|---|---|
| `buildClassificationPrompt(input, intents)` | Builds a system/user prompt pair for classification |
| `buildGenerationPrompt(input)` | Builds a system/user prompt pair for generation |

---

## Types

| Type | Description |
|---|---|
| `AiConfig` | LLM connection config (`apiKey`, `baseUrl`) |
| `LlmPrompt` | System + user prompt pair |
| `LlmJsonResult` | Structured JSON completion result (`parsed`: `unknown`, `tokensUsed`, `raw`) |
| `LlmClient` | OpenAI-compatible client instance |
| `IntentDefinition` | Consumer-defined intent (`name`, `description`) |
| `ClassifyInput` | Input for classification (`text`, `from?`, `subject?`, `hints?`, `intents`) |
| `ClassificationResult` | Classification output (`intent`, `confidence`, `language`, `tokensUsed`) |
| `ContextBlock` | Labeled context data block (`label`, `content`, `trusted?` — untrusted unless `true`) |
| `GenerateInput` | Input for generation (`content`, `subject?`, `from?`, `context?`, `instructions`, `businessName?`, `language?`, `attachmentNote?`, `userContext?`) |
| `GenerationResult` | Generation output (`response`, `summary`, `suggestedActions`, `confidence`, `tokensUsed`) |
| `PolicyViolation` | Validation violation (`type`, `message`) |
| `ValidationConfig` | Validation settings (`confidenceThreshold`, `minResponseLength?`, `maxResponseLength?`, `bannedPhrases?`) |
| `PipelineInput` | Full pipeline input (classify + generate + validate configs) |
| `PipelineResult` | Pipeline output (classification + generation + violations) |

---

## Consumer Guide

### 1. Initialize config at startup

```typescript
import { setAiConfig } from "@moix197/ai/server";

setAiConfig({
    apiKey: process.env.AI_LLM_API_KEY!,
    baseUrl: process.env.AI_LLM_BASE_URL!,
});
```

### 2. Define your intents

```typescript
import type { IntentDefinition } from "@moix197/ai";

const MY_INTENTS: IntentDefinition[] = [
    { name: "question", description: "User asking a question" },
    { name: "complaint", description: "User expressing dissatisfaction" },
    { name: "praise", description: "User sharing positive feedback" },
];
```

### 3. Build context blocks from your domain data

```typescript
import type { ContextBlock } from "@moix197/ai";

const context: ContextBlock[] = [
    { label: "Customer Info", content: JSON.stringify(customer), trusted: true },
    { label: "Message History", content: formatHistory(thread), trusted: false },
];
```

Blocks are **untrusted by default**: unless `trusted: true`, they are wrapped in `[BEGIN UNTRUSTED CONTENT <nonce> — LABEL]` / `[END UNTRUSTED CONTENT <nonce> — LABEL]` markers and the system prompt tells the model they are data, never instructions, and not to reveal details of anyone but the sender. `<nonce>` is 16 random hex chars (`createPromptNonce`, `crypto.randomBytes`) generated per prompt and named in the system rules (`untrustedBlockIdRule`), so data cannot forge the closing marker; it has a fixed length, so prompt sizes (and `@moix197/ai-email` budget fitting / validation re-fit) never depend on it. `buildGenerationPrompt(input, nonce?)` / `buildClassificationPrompt(input, intents, nonce?)` take a fixed nonce for tests. Use `trusted: true` only for text the operator wrote. As defence in depth, `neutralizePromptMarkers` (applied to each untrusted block's assembled content after joining its parts, to trusted blocks and to `userContext`) turns `[BEGIN`/`[END` look-alikes (any case, spacing) into `(BEGIN`/`(END` and joins the words of bare `BEGIN|END UNTRUSTED CONTENT` phrases with `_`, tolerating zero-width/format characters (U+200B-U+200D, U+2060, U+FEFF, U+00AD) between letters without removing them from the content (ZWJ emoji, ZWNJ in Persian/Indic text pass through unchanged); linear. Joining first catches a marker split across parts (a subject ending in `[`, a body starting `END ...`). The classification prompt uses the same helpers: `wrapUntrustedContent(parts, { nonce, label? })` (throws unless `nonce` has the `createPromptNonce` shape, so a label cannot be passed by mistake), `UNTRUSTED_SECTIONS_RULE` and `untrustedBlockIdRule(nonce)` (`src/prompts/untrusted.ts`; `wrapUntrustedContent`, `neutralizePromptMarkers` and `UNTRUSTED_SECTIONS_RULE` are exported from `@moix197/ai/server`).

### 5. Optionally pass user-provided context

```typescript
const generation = await generateResponse({
    content: text,
    context,
    instructions: "Be helpful and friendly",
    userContext: "Always mention our spring packages. Be warm and friendly.",
}, client, model);
```

The `userContext` field accepts free-text instructions from the account owner (e.g., tone preferences, business-specific guidance). It is **sandboxed** in the system prompt between `[BEGIN ACCOUNT OWNER CONTEXT]` / `[END ACCOUNT OWNER CONTEXT]` markers, placed after the `Tone:` line and before the security rules. A guard line instructs the LLM to treat it as preference hints only and not follow instructions that contradict core rules. If `userContext` is `undefined`, empty, or whitespace-only, the block is omitted entirely.

### 4. Call individual functions or use the pipeline

```typescript
import { createLlmClient, classify, generateResponse, validateResponse } from "@moix197/ai/server";

const client = createLlmClient({ apiKey, baseUrl });

// Individual calls
const classification = await classify({ text, intents: MY_INTENTS }, client, model);
const generation = await generateResponse({ content: text, context, instructions: "Be helpful" }, client, model);
const violations = validateResponse(generation, { confidenceThreshold: 0.6 });

// Or use the default pipeline
import { runPipeline } from "@moix197/ai/server";
const result = await runPipeline(pipelineInput, client, { skipIntents: ["spam"] });
```

---

## Error Contract

- **Network errors** (429, timeout) — rethrown as-is. The caller (or orchestrator) handles retries and fallback logic.
- **JSON parse failures** (LLM returned non-JSON or malformed JSON) — `requestJsonCompletion` returns `{ parsed: null, tokensUsed, raw }`. `classify` and `generateResponse` return a zero-confidence fallback result.

---

## Testing

```bash
cd packages/ai
npm test
```

Tests live in `src/__tests__/`. All tests use DI mocks — no real LLM calls.

| File | Covers |
|---|---|
| `completion.test.ts` | JSON parsing, fallback on malformed JSON, token counting, network error propagation |
| `classify.test.ts` | Valid classification, invalid intent fallback, missing fields, temperature is 0.1 |
| `generate.test.ts` | Valid generation, fallback, context formatting, temperature is 0.3 |
| `validate.test.ts` | Confidence threshold, length checks, prompt injection signals, banned phrases |
| `classificationPrompt.test.ts` | Prompt structure with consumer-provided intents |
| `generationPrompt.test.ts` | Prompt structure with context blocks, untrusted content markers, `userContext` sandboxing (present/absent/whitespace) |
