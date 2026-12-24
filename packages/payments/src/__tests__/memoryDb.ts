/**
 * Tiny in-memory stand-in for the injected db functions (`getDataFromDb`,
 * `addItemToDb`, `updateItemFromDb`): enough Mongo filter semantics for the
 * billing lifecycle tests (equality, dotted paths, $in/$nin/$ne/$lt/$lte/$gt/
 * $gte/$exists, $or/$and), `$set` of flattened dot paths (throwing like Mongo
 * on a null parent) and raw `$set` / `$unset` / `$addToSet`. Ids compare as
 * strings, dates by time. Enforces the Subscription model's partial unique
 * indexes (one `active` per tenantId+parentModel+parent_id, one `scheduled`
 * per tenantId+parent_id) like Mongo: a write that breaks one throws E11000
 * and changes nothing. `addItemsWithTransaction` applies all or nothing and,
 * like `@moix197/db`, aborts on an update that matches nothing or changes
 * nothing (`modifiedCount === 0`).
 */
import { vi } from "vitest";
import {
    isRecord,
    type AddItemsWithTransaction,
    type DbFilter,
    type DbInsertQuery,
    type DbReadQuery,
    type DbUpdateQuery,
    type UpdateItemFromDb,
} from "../documents";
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

/** Mongo `$set` of a dot path: a missing parent is created, a null/scalar one is an error. */
function writePath(row: Row, path: string, value: unknown): void {
    const keys = path.split(".");
    let target: Row = row;
    for (const key of keys.slice(0, -1)) {
        const next = target[key];
        if (next === undefined) target[key] = {};
        else if (!isRecord(next) || next instanceof Date || Array.isArray(next)) {
            // Same failure as MongoDB: "Cannot create field 'x' in element {key: null}".
            throw new Error(`Cannot create field '${keys[keys.length - 1]}' in element {${key}: ${JSON.stringify(next)}}`);
        }
        target = target[key] as Row;
    }
    target[keys[keys.length - 1]!] = value;
}

function unsetPath(row: Row, path: string): void {
    const keys = path.split(".");
    const parent = readPath(row, keys.slice(0, -1).join("."));
    const holder = keys.length === 1 ? row : parent;
    if (isRecord(holder)) delete holder[keys[keys.length - 1]!];
}

/** `$addToSet` equality: whole documents compare by content (like Mongo), scalars like filters. */
function isSameSetMember(a: unknown, b: unknown): boolean {
    if (isRecord(a) && isRecord(b) && !(a instanceof Date) && !(b instanceof Date)) return JSON.stringify(a) === JSON.stringify(b);
    return isEqual(a, b);
}

function addToSetPaths(row: Row, addToSet: Row): void {
    for (const [path, value] of Object.entries(addToSet)) {
        const list = Array.isArray(readPath(row, path)) ? (readPath(row, path) as unknown[]) : [];
        if (!list.some((v) => isSameSetMember(v, value))) writePath(row, path, [...list, value]);
    }
}

/**
 * Applies an update like `updateDocument` (`@moix197/db`): raw operators
 * (`$set` / `$unset` / `$addToSet`) when given, else `$set` of the flattened
 * data. Throws like Mongo before changing anything on a null parent.
 */
export function applyMongoUpdate(row: Row, data: Row | undefined, raw?: Row | null): void {
    const draft = structuredClone(row);
    if (raw) {
        if (isRecord(raw.$set)) for (const [path, value] of Object.entries(raw.$set)) writePath(draft, path, value);
        if (isRecord(raw.$unset)) for (const path of Object.keys(raw.$unset)) unsetPath(draft, path);
        if (isRecord(raw.$addToSet)) addToSetPaths(draft, raw.$addToSet);
    } else {
        for (const [path, value] of Object.entries(flatten(data ?? {}))) writePath(draft, path, value);
    }
    for (const key of Object.keys(row)) delete row[key];
    Object.assign(row, draft);
}

let idCounter = 0;
function nextId(): string {
    idCounter += 1;
    return idCounter.toString(16).padStart(24, "f");
}

/** Mongo-like `sort` (dot paths, 1 / -1; missing values first ascending). */
function sortRows(rows: Row[], sort: Record<string, 1 | -1> | undefined): Row[] {
    if (!sort) return rows;
    const keys = Object.entries(sort);
    return [...rows].sort((a, b) => {
        for (const [path, dir] of keys) {
            const x = toComparable(readPath(a, path));
            const y = toComparable(readPath(b, path));
            if (x === y) continue;
            if (x === null) return -dir;
            if (y === null) return dir;
            return (x < y ? -1 : 1) * dir;
        }
        return 0;
    });
}

/** Partial unique indexes of `Subscription.model.ts`: key fields per status. */
const SUBSCRIPTION_UNIQUE_INDEXES: Array<{ status: string; keys: string[] }> = [
    { status: "active", keys: ["tenantId", "parentModel", "parent_id"] },
    { status: "scheduled", keys: ["tenantId", "parent_id"] },
];

function assertUniqueIndexes(category: string, rows: Row[]): void {
    if (category !== "subscriptions") return;
    for (const { status, keys } of SUBSCRIPTION_UNIQUE_INDEXES) {
        const seen = new Set<string>();
        for (const row of rows.filter((r) => r.status === status)) {
            const key = keys.map((k) => String(toComparable(readPath(row, k)))).join("|");
            if (seen.has(key)) throw new Error(`E11000 duplicate key error collection: subscriptions (${status}: ${key})`);
            seen.add(key);
        }
    }
}

/** In-memory db: tables keyed by category; the mocks read and write them. */
export function createMemoryDb(tables: MemoryTables) {
    const table = (category: string) => (tables[category] ??= []);

    const getDataFromDb = mockGetDataFromDb(async ({ category, data, limit, sort }: DbReadQuery) =>
        // Copies, like lean reads: later writes never change a row already read.
        sortRows(table(category).filter((row) => matchesFilter(row, data ?? {})), sort)
            .slice(0, limit && limit > 0 ? limit : undefined)
            .map((row) => structuredClone(row)),
    );

    /** Runs `write` on a copy of the tables and keeps it only when every unique index still holds. */
    const commit = <T>(write: () => T): T => {
        const snapshot = structuredClone(tables);
        try {
            const result = write();
            for (const [category, rows] of Object.entries(tables)) assertUniqueIndexes(category, rows);
            return result;
        } catch (error) {
            for (const key of Object.keys(tables)) delete tables[key];
            Object.assign(tables, snapshot);
            throw error;
        }
    };

    const insertRow = (category: string, data: object): Row => {
        const row: Row = { _id: nextId(), ...data };
        table(category).push(row);
        return row;
    };

    const addItemToDb = mockAddItemToDb(async ({ category, data }: DbInsertQuery) =>
        commit(() => insertRow(category, data)),
    );

    const updateItemFromDb = vi.fn<UpdateItemFromDb>(async ({ category, id, data, filterValues, customUpdateField }: DbUpdateQuery) =>
        commit(() => {
            const filter = { ...(filterValues ?? {}), _id: id };
            const row = table(category).find((r) => matchesFilter(r, filter));
            if (!row) return { matchedCount: 0, modifiedCount: 0 };
            applyMongoUpdate(row, data, isRecord(customUpdateField) ? customUpdateField : null);
            return { matchedCount: 1, modifiedCount: 1 };
        }),
    );

    /** All operations or none; an update that matches nothing aborts like `@moix197/db`. */
    const addItemsWithTransaction = vi.fn<AddItemsWithTransaction>(async ({ operations }) =>
        commit(() => {
            for (const op of operations) {
                if (op.type === "insert") {
                    insertRow(op.category, op.data);
                    continue;
                }
                const row = table(op.category).find((r) => matchesFilter(r, op.filter));
                if (!row) throw new Error(`Transaction failed: Failed to update document in ${op.category}`);
                const before = JSON.stringify(row);
                applyMongoUpdate(row, op.update, op.rawUpdate ?? null);
                // Like `@moix197/db` (modifiedCount === 0 throws): a matched no-op aborts too.
                if (JSON.stringify(row) === before) throw new Error(`Transaction failed: Failed to update document in ${op.category}`);
            }
            return [];
        }),
    );

    const find = (category: string, id: string): Row | undefined => table(category).find((r) => isEqual(r._id, id));

    return { tables, getDataFromDb, addItemToDb, updateItemFromDb, addItemsWithTransaction, find };
}
