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
 * then the email body's tail down to its share of the budget
 * (BODY_SHARE_BEFORE_CONTEXT_DROP), then context records (last first, the
 * sender's contact record last), then the rest of the body's tail.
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

/**
 * Share of the budget left after the fixed prompt (no context, empty body)
 * that the body may keep before context records are dropped for it.
 */
export const BODY_SHARE_BEFORE_CONTEXT_DROP = 0.6;

/**
 * Drop steps, lowest priority first: thread messages (oldest first), then
 * context items (last category's last item first; an empty category is one
 * step), then the contact record. `threadEnd`/`categoriesEnd`/`total` are the
 * step counts after which each group is gone.
 */
interface DropPlan {
    threadEnd: number;
    categoriesEnd: number;
    total: number;
}

function planContextDrops(context: ContextData): DropPlan {
    const threadEnd = context.threadHistory.length;
    const categoriesEnd = threadEnd + context.categories.reduce((sum, c) => sum + Math.max(c.items.length, 1), 0);
    return { threadEnd, categoriesEnd, total: categoriesEnd + (context.contactInfo ? 1 : 0) };
}

/** Categories without their last `drops` steps (see DropPlan). */
function dropCategorySteps(categories: ContextData["categories"], drops: number): ContextData["categories"] {
    let remaining = drops;
    let end = categories.length;
    while (end > 0 && remaining >= Math.max(categories[end - 1].items.length, 1)) {
        remaining -= Math.max(categories[end - 1].items.length, 1);
        end--;
    }
    if (remaining === 0 || end === 0) return categories.slice(0, end);
    const last = categories[end - 1];
    return [...categories.slice(0, end - 1), { ...last, items: last.items.slice(0, last.items.length - remaining) }];
}

/** `context` after its first `drops` drop steps, built directly (no step-by-step rebuild). */
export function contextAfterDrops(context: ContextData, drops: number): ContextData {
    if (drops <= 0) return context;
    const plan = planContextDrops(context);
    const threadHistory = context.threadHistory.slice(Math.min(drops, plan.threadEnd));
    const categories = drops > plan.threadEnd ? dropCategorySteps(context.categories, drops - plan.threadEnd) : context.categories;
    const contactInfo = drops > plan.categoriesEnd ? null : context.contactInfo;
    return { ...context, threadHistory, categories, contactInfo };
}

/**
 * First `k` in [from, to] with fits(k), or null. Each drop step shrinks the
 * prompt except, possibly, the ones that empty a group (its placeholder text,
 * e.g. "(no prior thread messages)", can be longer than a tiny last record):
 * fits is monotone between those steps, so each run is binary-searched and
 * the group-emptying steps are checked on their own. Same answer as trying
 * every k in order, with O(log n) prompt builds instead of O(n).
 */
function firstFittingDrop(plan: DropPlan, from: number, to: number, fits: (drops: number) => boolean): number | null {
    const runs: Array<[number, number]> = [
        [0, plan.threadEnd - 1],
        [plan.threadEnd, plan.threadEnd],
        [plan.threadEnd + 1, plan.categoriesEnd - 1],
        [plan.categoriesEnd, plan.categoriesEnd],
        [plan.categoriesEnd + 1, plan.total],
    ];
    for (const [runStart, runEnd] of runs) {
        let lo = Math.max(runStart, from);
        let hi = Math.min(runEnd, to);
        if (lo > hi || !fits(hi)) continue;
        while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (fits(mid)) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }
    return null;
}

function measureDraftPrompt(params: DraftGeneratorParams): number {
    return promptChars(buildGenerationPrompt(buildDraftGenerateInput(params)));
}

function withBody(params: DraftGeneratorParams, body: string): DraftGeneratorParams {
    return { ...params, email: { ...params.email, body } };
}

/** Body cap that leaves context room: BODY_SHARE_BEFORE_CONTEXT_DROP of the budget left by the context-free prompt. */
function bodyFloorChars(base: DraftGeneratorParams, plan: DropPlan, maxInputChars: number): number {
    const bare = withBody({ ...base, contextData: contextAfterDrops(base.contextData, plan.total) }, "");
    return Math.floor(Math.max(0, maxInputChars - measureDraftPrompt(bare)) * BODY_SHARE_BEFORE_CONTEXT_DROP);
}

/**
 * Number of drop steps to apply: thread history goes first (with the body
 * capped at `maxBodyChars`); then the body may be cut down to its floor
 * (bodyFloorChars) before any context record is dropped.
 */
function chooseContextDrops(base: DraftGeneratorParams, fullBody: string, maxBodyChars: number, maxInputChars: number): number {
    const plan = planContextDrops(base.contextData);
    const fitsWith = (body: string) => (drops: number) =>
        measureDraftPrompt(withBody({ ...base, contextData: contextAfterDrops(base.contextData, drops) }, body)) <= maxInputChars;
    const fullCap = truncateBodyText(fullBody, maxBodyChars);
    const threadDrops = firstFittingDrop(plan, 0, plan.threadEnd, fitsWith(fullCap));
    if (threadDrops !== null) return threadDrops;
    const floorBody = truncateBodyText(fullBody, Math.min(maxBodyChars, bodyFloorChars(base, plan, maxInputChars)));
    return firstFittingDrop(plan, plan.threadEnd, plan.total, fitsWith(floorBody)) ?? plan.total;
}

/**
 * Draft params whose generation prompt fits `maxInputChars`: the body is
 * `fullBody` capped at `maxBodyChars`; when that does not fit, thread history
 * is dropped (oldest first), then the body is cut down to at most
 * BODY_SHARE_BEFORE_CONTEXT_DROP of the budget left by the context-free
 * prompt, then context records are dropped (last first, the sender's contact
 * record last), and finally the body is cut to whatever room is left.
 * `base.email.body` is ignored. Deterministic, so the validation stage can
 * recompute exactly what the model saw.
 */
export function fitDraftParamsToInputBudget(
    base: DraftGeneratorParams,
    fullBody: string,
    maxBodyChars: number,
    maxInputChars: number,
): DraftGeneratorParams {
    const drops = chooseContextDrops(base, fullBody, maxBodyChars, maxInputChars);
    const params = { ...base, contextData: contextAfterDrops(base.contextData, drops) };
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
