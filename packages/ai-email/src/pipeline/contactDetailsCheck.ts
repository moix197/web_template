import type { PolicyViolation } from "@moix197/ai/server";

// The lookbehind starts a match only at the beginning of a local-part run:
// without it a long run with no "@" is rescanned from every offset (quadratic).
const EMAIL_PATTERN = /(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Runs of digits with common phone separators; filtered to 7–15 digits below.
// Linear: a failed attempt only rescans the few characters before the next digit.
const PHONE_PATTERN = /\+?\d[\d\s().-]{5,}\d/g;
const MIN_PHONE_DIGITS = 7;
const MAX_PHONE_DIGITS = 15;
/** Max country-code (or international-prefix) digits by which two forms of a number may differ. */
const MAX_COUNTRY_CODE_DIGITS = 3;
// Anchored, bounded quantifiers: dates such as 2024-01-15 or 15.01.2024.
const DATE_SHAPE = /^(?:\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2}[-./]\d{2,4})$/;

interface PhoneToken {
    digits: string;
    /** Written like a phone: leading "+" or digit groups with separators, and not a date. */
    phoneShaped: boolean;
}

function extractEmails(text: string): string[] {
    return (text.match(EMAIL_PATTERN) ?? []).map((e) => e.toLowerCase());
}

function isPhoneShaped(raw: string): boolean {
    if (DATE_SHAPE.test(raw)) return false;
    return raw.startsWith("+") || /[\s().-]/.test(raw);
}

function extractPhones(text: string): PhoneToken[] {
    return (text.match(PHONE_PATTERN) ?? [])
        .map((raw) => ({ digits: raw.replace(/\D/g, ""), phoneShaped: isPhoneShaped(raw) }))
        .filter((p) => p.digits.length >= MIN_PHONE_DIGITS && p.digits.length <= MAX_PHONE_DIGITS);
}

/** Same number with or without a country code / leading zeros (e.g. +34 612 345 678 vs 612345678). */
function isSameNumberModuloCountryCode(a: string, b: string): boolean {
    const x = a.replace(/^0+/, "");
    const y = b.replace(/^0+/, "");
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    return short.length >= MIN_PHONE_DIGITS && long.length - short.length <= MAX_COUNTRY_CODE_DIGITS && long.endsWith(short);
}

/**
 * A draft phone is known when the sources hold the exact same digits, or a
 * phone-shaped token that is the same number up to a country code. Bare digit
 * runs (order numbers, ids) and dates only match exactly, so they cannot
 * whitelist other numbers by suffix.
 */
function isKnownPhone(digits: string, known: PhoneToken[]): boolean {
    return known.some(
        (k) => k.digits === digits || (k.phoneShaped && isSameNumberModuloCountryCode(k.digits, digits)),
    );
}

/**
 * Cheap leak check for AI drafts: lists email addresses and phone numbers in
 * the draft that appear in none of the allowed sources (the sender-scoped
 * context snapshot, the inbound email/thread, the owner's AI context).
 * Only emails (exact, case-insensitive) and phone numbers are checked: URLs,
 * IBANs, postal addresses etc. are not. Linear in the input size.
 * Returns a violation for human review; it never blocks the draft.
 */
export function findUnverifiedContactDetails(
    draftReply: string,
    allowedSources: string[],
): PolicyViolation | null {
    const sourceText = allowedSources.join("\n");
    const knownEmails = new Set(extractEmails(sourceText));
    const knownPhones = extractPhones(sourceText);

    const unknownEmails = [...new Set(extractEmails(draftReply))].filter((e) => !knownEmails.has(e));
    const draftPhones = new Set(extractPhones(draftReply).map((p) => p.digits));
    const unknownPhones = [...draftPhones].filter((d) => !isKnownPhone(d, knownPhones));
    if (unknownEmails.length === 0 && unknownPhones.length === 0) return null;

    const details = [...unknownEmails, ...unknownPhones].join(", ");
    return {
        type: "unverified_contact_details",
        message: `Draft contains contact details not found in the sender's records or the email thread: ${details}. Review before sending.`,
    };
}
