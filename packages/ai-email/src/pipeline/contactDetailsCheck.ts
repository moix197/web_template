import type { PolicyViolation } from "@moix197/ai/server";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Runs of digits with common phone separators; filtered to 7–15 digits below.
const PHONE_PATTERN = /\+?\d[\d\s().-]{5,}\d/g;
const MIN_PHONE_DIGITS = 7;
const MAX_PHONE_DIGITS = 15;

function extractEmails(text: string): string[] {
    return (text.match(EMAIL_PATTERN) ?? []).map((e) => e.toLowerCase());
}

function extractPhoneDigits(text: string): string[] {
    return (text.match(PHONE_PATTERN) ?? [])
        .map((p) => p.replace(/\D/g, ""))
        .filter((d) => d.length >= MIN_PHONE_DIGITS && d.length <= MAX_PHONE_DIGITS);
}

/** A phone is known when its last 7+ digits match a phone found in the sources (tolerates country codes). */
function isKnownPhone(digits: string, knownDigits: string[]): boolean {
    return knownDigits.some((known) => known.endsWith(digits) || digits.endsWith(known));
}

/**
 * Cheap leak check for AI drafts: lists email addresses and phone numbers in
 * the draft that appear in none of the allowed sources (the sender-scoped
 * context snapshot, the inbound email/thread, the owner's AI context).
 * Returns a violation for human review; it never blocks the draft.
 */
export function findUnverifiedContactDetails(
    draftReply: string,
    allowedSources: string[],
): PolicyViolation | null {
    const sourceText = allowedSources.join("\n");
    const knownEmails = new Set(extractEmails(sourceText));
    const knownPhones = extractPhoneDigits(sourceText);

    const unknownEmails = [...new Set(extractEmails(draftReply))].filter((e) => !knownEmails.has(e));
    const unknownPhones = [...new Set(extractPhoneDigits(draftReply))].filter((d) => !isKnownPhone(d, knownPhones));
    if (unknownEmails.length === 0 && unknownPhones.length === 0) return null;

    const details = [...unknownEmails, ...unknownPhones].join(", ");
    return {
        type: "unverified_contact_details",
        message: `Draft contains contact details not found in the sender's records or the email thread: ${details}. Review before sending.`,
    };
}
