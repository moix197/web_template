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
