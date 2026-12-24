/** Narrows a record to the fields a draft may use (`fields` of a `scopedTo` rule). */

type Fields = Record<string, unknown>;

const isGroup = (value: unknown): value is Fields => typeof value === "object" && value !== null;

/** Text, numbers and yes/no only: an id, a list or a nested record is never copied whole. */
function isPlain(value: unknown): value is string | number | boolean {
    return (typeof value === "string" && value !== "") || typeof value === "number" || typeof value === "boolean";
}

/** One entry of a list as text: the value alone, or `label: Wedding Day, count: 2` for several. */
function entryText(entry: unknown, keys: readonly string[]): string {
    // An entry switched off in its list is not offered
    if (!isGroup(entry) || entry.isActive === false) return "";
    const found = keys.filter((key) => isPlain(entry[key]));
    return found.map((key) => (keys.length > 1 ? `${key}: ${entry[key]}` : String(entry[key]))).join(", ");
}

/**
 * `fields` are names (`"status"`) or names inside a list or group
 * (`"includedSessions.label"`), which become one text. Whatever is not named, or
 * is not text, a number or yes/no, is left out.
 */
export function pickContextFields(item: Fields, fields: readonly string[]): Fields {
    const picked: Fields = {};
    const inside = new Map<string, string[]>();
    for (const field of fields) {
        const [name = "", key] = field.split(".");
        if (key === undefined) {
            if (isPlain(item[name])) picked[name] = item[name];
        } else {
            inside.set(name, [...(inside.get(name) ?? []), key]);
        }
    }
    for (const [name, keys] of inside) {
        const value = item[name];
        const text = (Array.isArray(value) ? value : [value]).map((entry) => entryText(entry, keys)).filter(Boolean).join("; ");
        if (text) picked[name] = text;
    }
    return picked;
}
