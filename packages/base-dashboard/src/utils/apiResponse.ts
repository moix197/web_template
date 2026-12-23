import { readProperty, type AutoSaveResult } from "@moix197/helpers";
import type { DashboardItem } from "../types/dashboard.types";

/**
 * Body of an `apiHandler` route as `getCall` / `postCall` resolve it:
 * `{ err: false, ...handlerResult }` on success, `{ err: true, message }`
 * when the handler throws, and `{ err: true, error }` when the fetch itself
 * fails. Responses arrive as `unknown` and are read with the helpers below,
 * which keep the optional-chaining semantics of direct property reads.
 */
export type ApiSuccess<TResult> = {
    err: false;
    result?: TResult;
    message?: string;
};

export type ApiFailure = {
    err: true;
    message?: string;
    error?: string;
};

export type ApiResponse<TResult> = ApiSuccess<TResult> | ApiFailure;

/** Payload of the list reads (`/api/getData`, `/api/global/data`, `/api/getAssignedItems`). */
export type ListResult = {
    value?: unknown;
    allowed?: boolean;
    message?: string;
};

/**
 * The error text of a response: `response.message` when `err === true`
 * (the `apiHandler` shape `{ err: true, message }`), else
 * `err.message || String(err)`. `null` when the response has no error.
 */
export function readResponseError(response: unknown): string | null {
    const err = readProperty(response, "err");
    if (!err) return null;
    if (err === true) {
        const text = readProperty(response, "message");
        return typeof text === "string" && text ? text : "Request failed";
    }
    const message = readProperty(err, "message");
    return typeof message === "string" && message ? message : String(err);
}

/**
 * A `getCall` / `postCall` body as the `AutoSaveResult` that form save
 * callbacks resolve with. Form consumers read only `err` (by truthiness),
 * `message` and `data`; a body that is not an object counts as no response.
 */
export function toAutoSaveResult(body: unknown): AutoSaveResult {
    if (typeof body !== "object" || body === null) return undefined;
    const message = readProperty(body, "message");
    return {
        err: Boolean(readProperty(body, "err")),
        message: typeof message === "string" ? message : undefined,
        data: readProperty(body, "data"),
    };
}

/** `response.result` (`undefined` when absent). */
export function readResponseResult(response: unknown): unknown {
    return readProperty(response, "result");
}

/**
 * `payload.value ?? []`: the rows of a list payload (`result` of a list
 * read, or one `/api/getBulkData` entry), as sent. The list routes return
 * the category's documents (`value: Doc[]`); `TRow` is the row shape the
 * caller's category stores. This is the package's single trust boundary for
 * list data: rows are not validated here (validating would change what the
 * cache holds), every list read goes through this declared contract.
 */
export function readRows<TRow extends DashboardItem = DashboardItem>(
    payload: unknown,
): TRow[] {
    const value: unknown = readProperty(payload, "value") ?? [];
    return value as TRow[];
}

/** `response.result.value ?? []` (see `readRows`). */
export function readListValue<TRow extends DashboardItem = DashboardItem>(
    response: unknown,
): TRow[] {
    return readRows<TRow>(readResponseResult(response));
}

/** `response.result.allowed ?? true`. */
export function readListAllowed(response: unknown): boolean {
    const allowed = readProperty(readResponseResult(response), "allowed");
    return allowed === undefined || allowed === null ? true : Boolean(allowed);
}
