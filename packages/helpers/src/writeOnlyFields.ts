/**
 * Write-only config fields (`writeOnly: true` on an update-form field, e.g. a
 * merchant account's `credentials`): the stored value never leaves the server.
 * Reads get an empty object plus "is set" flags (`<name>Set`), and an update
 * only writes the sub-values the user typed, so an untouched form keeps the
 * stored ones. The sub-fields are the form's radio children whose `parentName`
 * is the field. Pure; safe in client and server code.
 */
import { isRecord } from "./configHelpers/readFormFields";
import type { DataRecord } from "./types/dataTypes";

export interface WriteOnlySubField {
    readonly name: string;
    readonly validation: string;
}

export interface WriteOnlyField {
    readonly name: string;
    readonly subFields: readonly WriteOnlySubField[];
}

/** Row key holding the flags of a write-only field, e.g. `credentialsSet: { mp_access_token: true }`. */
export function writeOnlyFlagsKey(fieldName: string): string {
    return `${fieldName}Set`;
}

function readUpdateFields(cfgForCat: unknown): Record<string, unknown>[] {
    const forms = isRecord(cfgForCat) ? cfgForCat.forms : undefined;
    const update = isRecord(forms) ? forms.update : undefined;
    const values = isRecord(update) ? update.values : undefined;
    return Array.isArray(values) ? values.filter(isRecord) : [];
}

function isSubFieldOf(parentName: string) {
    return (entry: unknown): entry is WriteOnlySubField & { parentName: string } =>
        isRecord(entry) && entry.parentName === parentName && typeof entry.name === "string";
}

/** The category's write-only fields with their sub-fields (from its update form). */
export function listWriteOnlyFields(cfgForCat: unknown): WriteOnlyField[] {
    const fields = readUpdateFields(cfgForCat);
    const groups = fields
        .flatMap((field) => (Array.isArray(field.children) ? field.children : []))
        .filter(isRecord);
    const children = groups.flatMap((group): unknown[] => (Array.isArray(group.values) ? group.values : []));
    return fields
        .filter((field) => field.writeOnly === true)
        .map((field) => {
            const name = String(field.name);
            return { name, subFields: children.filter(isSubFieldOf(name)) };
        });
}

function isSet(value: unknown): boolean {
    return value !== undefined && value !== null && value !== "";
}

function readFlags(value: unknown, subFields: readonly WriteOnlySubField[]): Record<string, true> {
    const stored = isRecord(value) ? value : {};
    return Object.fromEntries(
        subFields.filter((sub) => isSet(stored[sub.name])).map((sub) => [sub.name, true as const]),
    );
}

/**
 * The row as a client may see it: every write-only field present on it becomes
 * `{}` and its `<name>Set` flags say which sub-values are stored. A row without
 * the field (not readable by the role) stays without both.
 */
export function redactWriteOnlyFields<T extends DataRecord>(row: T, cfgForCat: unknown): T | DataRecord {
    const present = listWriteOnlyFields(cfgForCat).filter((field) => field.name in row);
    if (present.length === 0) return row;
    const redacted: DataRecord = { ...row };
    for (const { name, subFields } of present) {
        redacted[name] = {};
        redacted[writeOnlyFlagsKey(name)] = readFlags(row[name], subFields);
    }
    return redacted;
}

/** One typed sub-value of a write-only field, addressed by its stored path. */
export interface WriteOnlyValue {
    readonly path: string;
    readonly value: string;
    readonly validation: string;
}

/**
 * Splits validated update values: `values` without the write-only fields, and
 * `typed` with only the known sub-values the user filled in. Blank, unknown and
 * non-string entries are dropped, so they can never clear or shape what is stored.
 */
export function splitWriteOnlyValues(
    values: DataRecord,
    cfgForCat: unknown,
): { values: DataRecord; typed: WriteOnlyValue[] } {
    const rest: DataRecord = { ...values };
    const typed: WriteOnlyValue[] = [];
    for (const { name, subFields } of listWriteOnlyFields(cfgForCat)) {
        const submitted = rest[name];
        delete rest[name];
        if (!isRecord(submitted)) continue;
        for (const sub of subFields) {
            const value = Object.prototype.hasOwnProperty.call(submitted, sub.name) ? submitted[sub.name] : undefined;
            if (typeof value !== "string" || !value.trim()) continue;
            typed.push({ path: `${name}.${sub.name}`, value: value.trim(), validation: sub.validation });
        }
    }
    return { values: rest, typed };
}
