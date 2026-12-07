import { extractTextFromHtml } from "@moix197/helpers/src/sanitizeHtml";
import type { IncomingEmail } from "@moix197/email-integrations";

/** `AI_EMAIL_MAX_BODY_CHARS` bounds: the default and the accepted range. */
export const DEFAULT_MAX_BODY_CHARS = 8000;
export const MIN_MAX_BODY_CHARS = 500;
export const MAX_MAX_BODY_CHARS = 50_000;

/**
 * `AI_EMAIL_MAX_BODY_CHARS`: max characters of an email body sent to the LLM.
 * Anything but an integer in [MIN, MAX] falls back to the default (warned).
 */
export function resolveMaxBodyChars(raw: string | undefined = process.env.AI_EMAIL_MAX_BODY_CHARS): number {
    if (raw === undefined || raw.trim() === "") return DEFAULT_MAX_BODY_CHARS;
    const value = Number(raw.trim());
    if (Number.isInteger(value) && value >= MIN_MAX_BODY_CHARS && value <= MAX_MAX_BODY_CHARS) return value;
    console.warn(
        `[ai-email] AI_EMAIL_MAX_BODY_CHARS must be an integer in ${MIN_MAX_BODY_CHARS}..${MAX_MAX_BODY_CHARS}; using ${DEFAULT_MAX_BODY_CHARS}`,
    );
    return DEFAULT_MAX_BODY_CHARS;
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
 * Body text for an LLM prompt, hard-capped at `maxChars` (clamped to the
 * accepted range). A truncated body is cut on a boundary and ends with a
 * marker telling the model it saw only the beginning.
 */
export function prepareEmailBodyForPrompt(email: StoredBody | null | undefined, maxChars: number): string {
    const cap = Math.min(Math.max(Math.trunc(maxChars) || DEFAULT_MAX_BODY_CHARS, MIN_MAX_BODY_CHARS), MAX_MAX_BODY_CHARS);
    const full = resolveEmailBodyText(email);
    if (full.length <= cap) return full;
    const kept = full.slice(0, findCutIndex(full, cap)).trimEnd();
    return `${kept}\n\n[Message truncated: only the first ${kept.length} of ${full.length} characters are shown.]`;
}
