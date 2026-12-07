import type { PolicyViolation } from "@moix197/ai/server";

export const UNTRUSTED_MARKER_IN_REPLY = "untrusted_marker_in_reply";

const INVISIBLE_FORMAT_CHARS = /[​-‍⁠﻿­]/g;
/** The prompt's block-marker phrase (also as neutralised, `UNTRUSTED_CONTENT`). Bounded by one line: linear. */
const MARKER_PHRASE = /untrusted[\s_]+content/i;

/**
 * Draft reply without the lines that echo the prompt's untrusted-block marker
 * phrase ("UNTRUSTED CONTENT", with or without the nonce; any case, spacing
 * or invisible characters), and the violation to report when any was
 * removed. Such a line is prompt scaffolding (or injected text imitating it),
 * never part of a reply to a customer. Linear in the reply length.
 */
export function stripUntrustedMarkerLines(reply: string): { reply: string; violation: PolicyViolation | null } {
    const lines = reply.split("\n");
    const kept = lines.filter((line) => !MARKER_PHRASE.test(line.replace(INVISIBLE_FORMAT_CHARS, "")));
    const removed = lines.length - kept.length;
    if (removed === 0) return { reply, violation: null };
    return {
        reply: kept.join("\n").trim(),
        violation: {
            type: UNTRUSTED_MARKER_IN_REPLY,
            message: `Draft echoed ${removed} prompt marker line(s) ("UNTRUSTED CONTENT"); they were removed. Review the draft: it may have been steered by the email content.`,
        },
    };
}
