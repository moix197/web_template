/**
 * Tiny in-memory stand-in for the injected db functions (`getDataFromDb`,
 * `addItemToDb`, `updateItemFromDb`): enough Mongo filter semantics for the
 * billing lifecycle tests (equality, dotted paths, $in/$nin/$ne/$lt/$lte/$gt/
 * $gte/$exists, $or/$and) and `$set` of flattened dot paths. Ids compare as
 * strings, dates by time.
 */
import { vi } from "vitest";
import { isRecord, type DbFilter, type DbInsertQuery, type DbReadQuery, type DbUpdateQuery, type UpdateItemFromDb } from "../documents";
import { mockAddItemToDb, mockGetDataFromDb } from "./fakeDb";

export type Row = Record<string, unknown>;
export type MemoryTables = Record<string, Row[]>;

function readPath(row: unknown, path: string): unknown {
    return path.split(".").reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), row);
}

function toComparable(value: unknown): number | string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.getTime();
    if (typeof value === "number") return value;
    return String(value);
}

function isEqual(a: unknown, b: unknown): boolean {
    return toComparable(a) === toComparable(b);
}

function compare(value: unknown, arg: unknown): number | null {
    const a = toComparable(value);
    const b = toComparable(arg);
    if (a === null || b === null) return null;
    return a < b ? -1 : a > b ? 1 : 0;
}

function isOperatorObject(cond: unknown): cond is Record<string, unknown> {
    return isRecord(cond) && !(cond instanceof Date) && Object.keys(cond).some((key) => key.startsWith("$"));
}

function matchesOperator(value: unknown, op: string, arg: unknown): boolean {
    const order = compare(value, arg);
    switch (op) {
        case "$in": return Array.isArray(arg) && arg.some((a) => isEqual(value, a));
        case "$nin": return Array.isArray(arg) && !arg.some((a) => isEqual(value, a));
        case "$ne": return !isEqual(value, arg);
        case "$lt": return order !== null && order < 0;
        case "$lte": return order !== null && order <= 0;
        case "$gt": return order !== null && order > 0;
        case "$gte": return order !== null && order >= 0;
        case "$exists": return (value !== undefined) === Boolean(arg);
        default: throw new Error(`memoryDb: unsupported operator ${op}`);
    }
}

export function matchesFilter(row: Row, filter: DbFilter): boolean {
    return Object.entries(filter).every(([key, cond]) => {
        if (key === "$or") return Array.isArray(cond) && cond.some((f) => isRecord(f) && matchesFilter(row, f));
        if (key === "$and") return Array.isArray(cond) && cond.every((f) => isRecord(f) && matchesFilter(row, f));
        const value = readPath(row, key);
        if (isOperatorObject(cond)) return Object.entries(cond).every(([op, arg]) => matchesOperator(value, op, arg));
        if (Array.isArray(value)) return value.some((v) => isEqual(v, cond));
        return isEqual(value, cond);
    });
}

function flatten(data: Row, prefix = "", out: Row = {}): Row {
    for (const [key, value] of Object.entries(data)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (isRecord(value) && !(value instanceof Date) && !Array.isArray(value) && Object.keys(value).length > 0) {
            flatten(value, path, out);
        } else {
            out[path] = value;
        }
    }
    return out;
}

function writePath(row: Row, path: string, value: unknown): void {
    const keys = path.split(".");
    let target: Row = row;
    for (const key of keys.slice(0, -1)) {
        const next = target[key];
        if (!isRecord(next)) target[key] = {};
        target = target[key] as Row;
    }
    target[keys[keys.length - 1]] = value;
}

let idCounter = 0;
function nextId(): string {
    idCounter += 1;
    return idCounter.toString(16).padStart(24, "f");
}

/** In-memory db: tables keyed by category; the mocks read and write them. */
export function createMemoryDb(tables: MemoryTables) {
    const table = (category: string) => (tables[category] ??= []);

    const getDataFromDb = mockGetDataFromDb(async ({ category, data }: DbReadQuery) =>
        // Copies, like lean reads: later writes never change a row already read.
        table(category).filter((row) => matchesFilter(row, data ?? {})).map((row) => structuredClone(row)),
    );

    const addItemToDb = mockAddItemToDb(async ({ category, data }: DbInsertQuery) => {
        const row: Row = { _id: nextId(), ...data };
        table(category).push(row);
        return row;
    });

    const updateItemFromDb = vi.fn<UpdateItemFromDb>(async ({ category, id, data, filterValues, customUpdateField }: DbUpdateQuery) => {
        const filter = { ...(filterValues ?? {}), _id: id };
        const row = table(category).find((r) => matchesFilter(r, filter));
        if (!row) return { matchedCount: 0, modifiedCount: 0 };
        const addToSet = isRecord(customUpdateField) ? customUpdateField.$addToSet : undefined;
        if (isRecord(addToSet)) {
            for (const [path, value] of Object.entries(addToSet)) {
                const list = Array.isArray(readPath(row, path)) ? (readPath(row, path) as unknown[]) : [];
                if (!list.some((v) => isEqual(v, value))) writePath(row, path, [...list, value]);
            }
        } else {
            for (const [path, value] of Object.entries(flatten(data))) writePath(row, path, value);
        }
        return { matchedCount: 1, modifiedCount: 1 };
    });

    const find = (category: string, id: string): Row | undefined => table(category).find((r) => isEqual(r._id, id));

    return { tables, getDataFromDb, addItemToDb, updateItemFromDb, find };
}
