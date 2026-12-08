export interface ParsedEmailAddress {
    email: string;
    name: string;
}

/** What `.` in a regex does not match: \n, \r, U+2028, U+2029. */
const LINE_TERMINATOR_CODES = new Set([0x0a, 0x0d, 0x2028, 0x2029]);

function hasLineTerminator(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        if (LINE_TERMINATOR_CODES.has(text.charCodeAt(i))) return true;
    }
    return false;
}

/**
 * Parses `Name <email@example.com>` or a bare `email@example.com`.
 * Same result as `/^(.*?)\s*<([^>]+)>$/` but with index scans: header values
 * are attacker-controlled and that regex is quadratic on them.
 */
export function parseEmailAddress(raw: string): ParsedEmailAddress {
    const bare = { name: "", email: raw.trim() };
    const end = raw.length - 1;
    if (end < 0 || raw[end] !== ">") return bare;
    // The address is the text between the first "<" after the previous ">" and the final ">".
    const open = raw.indexOf("<", raw.lastIndexOf(">", end - 1) + 1);
    if (open === -1 || open >= end - 1) return bare;
    const prefix = raw.slice(0, open).trimEnd();
    if (hasLineTerminator(prefix)) return bare;
    return { name: prefix.trim().replace(/^"|"$/g, ""), email: raw.slice(open + 1, end).trim() };
}

/** RFC 5321 path limits. */
const MAX_ADDRESS_LENGTH = 254;
const MAX_LOCAL_PART_LENGTH = 64;
// Unquoted dot-atom local part and an ASCII (punycode) domain: no whitespace,
// commas, semicolons, angle brackets, quotes or control characters.
const LOCAL_PART = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/**
 * True when `value` is exactly one bare addr-spec (`local@domain`). Header-derived
 * recipients must pass this before a send: `From: X <me@a.com, third@b.com>`
 * parses to an "address" that would mail extra recipients.
 */
export function isSingleEmailAddress(value: unknown): value is string {
    if (typeof value !== "string" || value.length === 0 || value.length > MAX_ADDRESS_LENGTH) return false;
    const at = value.indexOf("@");
    if (at <= 0 || at !== value.lastIndexOf("@")) return false;
    const local = value.slice(0, at);
    const domain = value.slice(at + 1);
    return local.length <= MAX_LOCAL_PART_LENGTH && LOCAL_PART.test(local) && DOMAIN.test(domain);
}
