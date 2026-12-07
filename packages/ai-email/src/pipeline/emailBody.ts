import { extractTextFromHtml } from "@moix197/helpers/src/sanitizeHtml";
import type { IncomingEmail } from "@moix197/email-integrations";

/** `AI_EMAIL_MAX_BODY_CHARS` bounds: the default and the accepted range. */
export const DEFAULT_MAX_BODY_CHARS = 8000;
export const MIN_MAX_BODY_CHARS = 500;
export const MAX_MAX_BODY_CHARS = 50_000;
/** `AI_EMAIL_CLASSIFY_MAX_BODY_CHARS` default (same accepted range): classification needs less. */
export const DEFAULT_CLASSIFY_MAX_BODY_CHARS = 2000;

/** Integer env value in [MIN_MAX_BODY_CHARS, MAX_MAX_BODY_CHARS], else `fallback` (warned when set). */
function resolveBodyCharsEnv(name: string, raw: string | undefined, fallback: number): number {
    if (raw === undefined || raw.trim() === "") return fallback;
    const value = Number(raw.trim());
    if (Number.isInteger(value) && value >= MIN_MAX_BODY_CHARS && value <= MAX_MAX_BODY_CHARS) return value;
    console.warn(`[ai-email] ${name} must be an integer in ${MIN_MAX_BODY_CHARS}..${MAX_MAX_BODY_CHARS}; using ${fallback}`);
    return fallback;
}

let warnedLegacyMaxBodyChars = false;

/**
 * `AI_EMAIL_MAX_BODY_CHARS`, or the deprecated `AI_MAX_BODY_CHARS` when only
 * that one is set (warned once per process).
 */
export function readMaxBodyCharsEnv(env: NodeJS.ProcessEnv = process.env): string | undefined {
    const current = env.AI_EMAIL_MAX_BODY_CHARS;
    const legacy = env.AI_MAX_BODY_CHARS;
    if ((current !== undefined && current.trim() !== "") || legacy === undefined || legacy.trim() === "") return current;
    if (!warnedLegacyMaxBodyChars) {
        warnedLegacyMaxBodyChars = true;
        console.warn("[ai-email] AI_MAX_BODY_CHARS is deprecated: rename it to AI_EMAIL_MAX_BODY_CHARS");
    }
    return legacy;
}

/**
 * `AI_EMAIL_MAX_BODY_CHARS`: max characters of an email body sent to the LLM
 * for draft generation (and validation). Anything but an integer in
 * [MIN, MAX] falls back to the default (warned).
 */
export function resolveMaxBodyChars(raw: string | undefined = readMaxBodyCharsEnv()): number {
    return resolveBodyCharsEnv("AI_EMAIL_MAX_BODY_CHARS", raw, DEFAULT_MAX_BODY_CHARS);
}

/** `AI_EMAIL_CLASSIFY_MAX_BODY_CHARS`: same for classification (default 2000, same range). */
export function resolveClassifyMaxBodyChars(raw: string | undefined = process.env.AI_EMAIL_CLASSIFY_MAX_BODY_CHARS): number {
    return resolveBodyCharsEnv("AI_EMAIL_CLASSIFY_MAX_BODY_CHARS", raw, DEFAULT_CLASSIFY_MAX_BODY_CHARS);
}

type StoredBody = Pick<IncomingEmail, "bodyText" | "bodyHtml" | "snippet">;

/**
 * Full plain text of a stored email: `bodyText`, else text derived from
 * `bodyHtml` (HTML-only emails; raw HTML never reaches a prompt), else the
 * provider snippet.
 */
export function resolveEmailBodyText(email: StoredBody | null | undefined): string {
    const plain = email?.bodyText?.trim();
    if (plain) return plain;
    const fromHtml = extractTextFromHtml(email?.bodyHtml);
    if (fromHtml) return fromHtml;
    return email?.snippet?.trim() ?? "";
}

/** Cut position <= maxChars on a paragraph, line or word break in the last 20%, else maxChars. */
function findCutIndex(text: string, maxChars: number): number {
    const window = text.slice(0, maxChars + 1);
    const floor = Math.floor(maxChars * 0.8);
    for (const separator of ["\n\n", "\n", " "]) {
        const at = window.lastIndexOf(separator, maxChars - separator.length);
        if (at >= floor) return at;
    }
    // Never split a UTF-16 surrogate pair.
    const code = text.charCodeAt(maxChars - 1);
    return code >= 0xd800 && code <= 0xdbff ? maxChars - 1 : maxChars;
}

/**
 * `full` cut to at most `maxChars` (>= 0) characters on a boundary, plus a
 * marker telling the model it saw only the beginning; unchanged when it fits.
 */
export function truncateBodyText(full: string, maxChars: number): string {
    const cap = Math.max(Math.trunc(maxChars) || 0, 0);
    if (full.length <= cap) return full;
    const kept = cap === 0 ? "" : full.slice(0, findCutIndex(full, cap)).trimEnd();
    return `${kept}\n\n[Message truncated: only the first ${kept.length} of ${full.length} characters are shown.]`;
}

/** `maxChars` clamped to the accepted range (non-numbers: the default). */
export function clampMaxBodyChars(maxChars: number): number {
    return Math.min(Math.max(Math.trunc(maxChars) || DEFAULT_MAX_BODY_CHARS, MIN_MAX_BODY_CHARS), MAX_MAX_BODY_CHARS);
}

/**
 * Body text for an LLM prompt, hard-capped at `maxChars` (clamped to the
 * accepted range). A truncated body is cut on a boundary and ends with a
 * marker telling the model it saw only the beginning.
 */
export function prepareEmailBodyForPrompt(email: StoredBody | null | undefined, maxChars: number): string {
    return truncateBodyText(resolveEmailBodyText(email), clampMaxBodyChars(maxChars));
}
