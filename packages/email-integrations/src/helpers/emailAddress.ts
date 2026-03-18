export interface ParsedEmailAddress {
    email: string;
    name: string;
}

export function parseEmailAddress(raw: string): ParsedEmailAddress {
    // Format: "Name <email@example.com>" or just "email@example.com"
    const match = raw.match(/^(.*?)\s*<([^>]+)>$/);
    if (match) {
        return {
            name: match[1].trim().replace(/^"|"$/g, ""),
            email: match[2].trim(),
        };
    }
    return { name: "", email: raw.trim() };
}
