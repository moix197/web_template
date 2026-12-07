import type { PolicyViolation } from "@moix197/ai/server";

export const UNTRUSTED_MARKER_IN_REPLY = "untrusted_marker_in_reply";

/** Removed lines quoted in the violation: at most this many, each cut to MAX_QUOTED_LINE_CHARS. */
const MAX_QUOTED_LINES = 5;
const MAX_QUOTED_LINE_CHARS = 200;

const INVISIBLE_FORMAT_CHARS = new RegExp("[\\u200B-\\u200D\\u2060\\uFEFF\\u00AD]", "g");
/** `[` + BEGIN/END: starts only at `[`, and each whitespace run is scanned from one `[`: linear. */
const BRACKETED_KEYWORD = /\[\s*(?:begin|end)\b/i;
/** "untrusted content" (also neutralised, `untrusted_content`): starts only at "untrusted": linear. */
const UNTRUSTED_CONTENT = /untrusted[\s_]+content/i;
/**
 * Bare marker phrase at the start of the line, after optional whitespace,
 * punctuation, symbols (`>`, `=`, `|`, backtick, ...) or digits (`1.`).
 * Anchored at position 0 and the prefix class excludes letters, so the line
 * is scanned once: linear.
 */
const BARE_MARKER = /^[\s\p{P}\p{S}\d]*(?:begin|end)[\s_]+untrusted[\s_]+content\b/iu;

/**
 * Marker-shaped line: `[BEGIN|END ... untrusted content ...`, or a line that
 * starts (after optional punctuation, symbols or digits) with `BEGIN|END UNTRUSTED CONTENT`
 * (any case, spacing, `_`, invisible chars). A sentence that merely contains
 * the words ("At the end untrusted content gets filtered") is not a marker.
 * The bracketed form is found as "first `[BEGIN|END`, then the phrase in the
 * rest" (no `[^\n]*` backtracking), so the check stays linear.
 */
function isMarkerLine(line: string): boolean {
    const visible = line.replace(INVISIBLE_FORMAT_CHARS, "");
    const bracket = BRACKETED_KEYWORD.exec(visible);
    if (bracket && UNTRUSTED_CONTENT.test(visible.slice(bracket.index))) return true;
    return BARE_MARKER.test(visible);
}

function quoteRemovedLines(lines: string[]): string {
    const quoted = lines
        .slice(0, MAX_QUOTED_LINES)
        .map((line) => JSON.stringify(line.length > MAX_QUOTED_LINE_CHARS ? `${line.slice(0, MAX_QUOTED_LINE_CHARS)}…` : line));
    const more = lines.length > MAX_QUOTED_LINES ? ` (+${lines.length - MAX_QUOTED_LINES} more)` : "";
    return `${quoted.join(", ")}${more}`;
}

/**
 * Draft reply without the lines that echo the prompt's untrusted-block
 * markers (with or without the nonce), and the violation to report when any
 * was removed, quoting the removed lines. Such a line is prompt scaffolding
 * (or injected text imitating it), never part of a reply to a customer.
 * Ordinary sentences that merely mention "untrusted content" are kept.
 * Linear in the reply length.
 */
export function stripUntrustedMarkerLines(reply: string): { reply: string; violation: PolicyViolation | null } {
    const kept: string[] = [];
    const removed: string[] = [];
    for (const line of reply.split("\n")) (isMarkerLine(line) ? removed : kept).push(line);
    if (removed.length === 0) return { reply, violation: null };
    return {
        reply: kept.join("\n").trim(),
        violation: {
            type: UNTRUSTED_MARKER_IN_REPLY,
            message: `Draft echoed ${removed.length} prompt marker line(s), removed: ${quoteRemovedLines(removed)}. Review the draft: it may have been steered by the email content.`,
        },
    };
}
