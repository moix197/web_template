import { buildClassificationPrompt, buildGenerationPrompt, promptChars } from "@moix197/ai/server";
import type { ContextData } from "../types";
import { buildDraftGenerateInput } from "./draftGenerator";
import type { DraftGeneratorParams } from "./draftGenerator";
import { buildEmailClassifyInput } from "./intentClassifier";
import type { EmailInput } from "./intentClassifier";
import { truncateBodyText } from "./emailBody";

/**
 * One budget per LLM call (`AI_LLM_MAX_INPUT_CHARS`, system + user prompt
 * characters). Prompts are measured with the real prompt builders, and the
 * lowest-priority parts are dropped first: thread history (oldest first),
 * then context records (last first, the sender's contact record last), then
 * the tail of the email body.
 */

/** Header-derived prompt fields are capped so a crafted header cannot eat the budget. */
export const MAX_PROMPT_SUBJECT_CHARS = 1000;
export const MAX_PROMPT_FROM_CHARS = 320;

/** Room kept for the truncation marker when the body is cut to fit. */
const TRUNCATION_MARKER_RESERVE = 120;

export const PROMPT_BUDGET_EXCEEDED_MESSAGE =
    "Prompt does not fit AI_LLM_MAX_INPUT_CHARS even without context and email body";

export function capPromptField(value: string, maxChars: number): string {
    return value.length > maxChars ? value.slice(0, maxChars) : value;
}

/**
 * `fullBody` cut (with a truncation marker) to at most `maxBodyChars`, and
 * further until `measure(body)` <= `maxInputChars`. Throws when even an
 * empty body does not fit.
 */
export function fitBodyToBudget(
    fullBody: string,
    maxBodyChars: number,
    maxInputChars: number,
    measure: (body: string) => number,
): string {
    let cap = Math.min(maxBodyChars, fullBody.length);
    let body = truncateBodyText(fullBody, cap);
    let size = measure(body);
    while (size > maxInputChars) {
        if (cap === 0) throw new Error(PROMPT_BUDGET_EXCEEDED_MESSAGE);
        cap = Math.max(0, cap - (size - maxInputChars) - TRUNCATION_MARKER_RESERVE);
        body = truncateBodyText(fullBody, cap);
        size = measure(body);
    }
    return body;
}

/** Context with its lowest-priority part removed, or null when nothing is left to remove. */
function dropLowestPriorityContext(context: ContextData): ContextData | null {
    if (context.threadHistory.length > 0) {
        return { ...context, threadHistory: context.threadHistory.slice(1) };
    }
    const last = context.categories.length - 1;
    if (last >= 0) {
        const items = context.categories[last].items.slice(0, -1);
        const categories = items.length > 0
            ? [...context.categories.slice(0, last), { ...context.categories[last], items }]
            : context.categories.slice(0, last);
        return { ...context, categories };
    }
    return context.contactInfo ? { ...context, contactInfo: null } : null;
}

function measureDraftPrompt(params: DraftGeneratorParams): number {
    return promptChars(buildGenerationPrompt(buildDraftGenerateInput(params)));
}

/**
 * Draft params whose generation prompt fits `maxInputChars`: the body is
 * `fullBody` capped at `maxBodyChars`, then context and body are trimmed as
 * described above. `base.email.body` is ignored. Deterministic, so the
 * validation stage can recompute exactly what the model saw.
 */
export function fitDraftParamsToInputBudget(
    base: DraftGeneratorParams,
    fullBody: string,
    maxBodyChars: number,
    maxInputChars: number,
): DraftGeneratorParams {
    const withBody = (p: DraftGeneratorParams, body: string): DraftGeneratorParams => ({ ...p, email: { ...p.email, body } });
    let params = withBody(base, truncateBodyText(fullBody, maxBodyChars));
    while (measureDraftPrompt(params) > maxInputChars) {
        const contextData = dropLowestPriorityContext(params.contextData);
        if (!contextData) break;
        params = { ...params, contextData };
    }
    const body = fitBodyToBudget(fullBody, maxBodyChars, maxInputChars, (b) => measureDraftPrompt(withBody(params, b)));
    return withBody(params, body);
}

/** Classification body: `fullBody` capped at `maxBodyChars`, cut further until the prompt fits. */
export function fitClassifyBodyToInputBudget(
    email: Omit<EmailInput, "body">,
    hints: string[],
    fullBody: string,
    maxBodyChars: number,
    maxInputChars: number,
): string {
    return fitBodyToBudget(fullBody, maxBodyChars, maxInputChars, (body) => {
        const input = buildEmailClassifyInput({ ...email, body }, hints);
        return promptChars(buildClassificationPrompt(input, input.intents));
    });
}
