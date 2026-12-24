/** Narrows a record to what a draft may use: the `fields` of its rule, or everything but notes and internal ids. */

import { isObjectIdString } from "@moix197/helpers";

type Fields = Record<string, unknown>;

const isGroup = (value: unknown): value is Fields => typeof value === "object" && value !== null;

/** Text, numbers and yes/no only: an id, a list or a nested record is never copied whole. */
function isPlain(value: unknown): value is string | number | boolean {
    return (typeof value === "string" && value !== "") || typeof value === "number" || typeof value === "boolean";
}

/** A plain value as it is, a date as text; undefined for anything else. */
function plainValue(value: unknown): string | number | boolean | undefined {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
    return isPlain(value) ? value : undefined;
}

const ENTRY_SEPARATOR = "; ";
const MORE = `${ENTRY_SEPARATOR}…`;

/** Cuts the text of a list between two entries, or inside the first when that alone is too long. Ends in `…`. */
export function shortenListText(text: string, maxChars: number): string {
    if (text.length <= maxChars) return text;
    const end = text.lastIndexOf(ENTRY_SEPARATOR, maxChars - MORE.length);
    return end > 0 ? text.slice(0, end) + MORE : `${text.slice(0, maxChars - 1)}…`;
}

/** One entry of a list as text: the value alone, or `label: Check-up, count: 2` for several. */
function entryText(entry: unknown, keys: readonly string[]): string {
    // An entry switched off in its list is not offered
    if (!isGroup(entry) || entry.isActive === false) return "";
    const found = keys.map((key) => ({ key, value: plainValue(entry[key]) })).filter(({ value }) => value !== undefined);
    return found.map(({ key, value }) => (keys.length > 1 ? `${key}: ${value}` : String(value))).join(", ");
}

/**
 * `fields` are names (`"status"`) or names inside a list or group
 * (`"includedSessions.label"`), which become one text. Whatever is not named, or
 * is not text, a number, a date or yes/no, is left out. A list that is already
 * one text (a stored context) stays as it was written: only the list as a whole
 * can still be left out, not one of its values.
 */
export function pickContextFields(item: Fields, fields: readonly string[]): Fields {
    const picked: Fields = {};
    const inside = new Map<string, string[]>();
    for (const field of fields) {
        const [name = "", key] = field.split(".");
        if (key === undefined) {
            const value = plainValue(item[name]);
            if (value !== undefined) picked[name] = value;
        } else {
            inside.set(name, [...(inside.get(name) ?? []), key]);
        }
    }
    for (const [name, keys] of inside) {
        const value = item[name];
        if (typeof value === "string" && value !== "") {
            picked[name] = value;
            continue;
        }
        const text = (Array.isArray(value) ? value : [value]).map((entry) => entryText(entry, keys)).filter(Boolean).join(ENTRY_SEPARATOR);
        if (text) picked[name] = text;
    }
    return picked;
}

/** `_id`, `tenantId`, `contactIds`, `external_id`, `customerID`; not `paid`. */
const INTERNAL_ID_NAME = /^_|^ids?$|(Id|ID|_id)s?$/;
const NOTE_NAME = /note/i;

/** An ObjectId of any copy of the bson library, or its text. */
const isId = (value: unknown): boolean => isObjectIdString(value) || (isGroup(value) && typeof value.toHexString === "function");

function withoutInternal(value: unknown): unknown {
    if (Array.isArray(value)) return value.filter((entry) => !isId(entry)).map(withoutInternal);
    if (!isGroup(value) || value instanceof Date) return value;
    return withoutInternalFields(value);
}

/** For a rule without `fields`: the record without notes, ids and the workspace, at any depth. A note under another name (`remarks`) stays. */
export function withoutInternalFields(item: Fields): Fields {
    const kept = Object.entries(item).filter(([name, value]) => !INTERNAL_ID_NAME.test(name) && !NOTE_NAME.test(name) && !isId(value));
    return Object.fromEntries(kept.map(([name, value]) => [name, withoutInternal(value)]));
}
