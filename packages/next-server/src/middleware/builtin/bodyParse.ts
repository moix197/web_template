import type { BodyParseConfig, MiddlewareModule } from "../types";
import {
    BodyTooLargeError,
    readBoundedText,
    rejectDeclaredBodyLength,
    withCappedBody,
} from "../../api/boundedRequestBody";

/** Default JSON body cap when neither the route nor `API_JSON_MAX_BYTES` sets one. */
export const DEFAULT_JSON_MAX_BYTES = 1024 * 1024;

/** Route override, else `API_JSON_MAX_BYTES` (positive integer), else 1 MiB. */
export function resolveJsonMaxBytes(cfg: BodyParseConfig | undefined): number {
    if (cfg?.maxBytes && cfg.maxBytes > 0) return cfg.maxBytes;
    const fromEnv = Number(process.env.API_JSON_MAX_BYTES);
    return Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_JSON_MAX_BYTES;
}

function isMultipartRequest(req: Request): boolean {
    return (req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data");
}

/**
 * The request a handler may read: its body capped (route `maxBytes`, else
 * env, else 1 MiB) whatever its content-type, so `req.json()` / `req.text()`
 * cannot exceed it. A declared Content-Length past the cap throws
 * `BodyTooLargeError` (413) now. Unchanged: no body, or multipart on a route
 * that opted in (`bodyParse.multipart`). Used by `bodyParse` and by
 * `composeMiddleware`'s chain-less paths, so the cap never depends on a
 * route declaring config.
 */
export function capRequestBodyFor(req: Request, cfg: BodyParseConfig | undefined): Request {
    if (!req.body || (cfg?.multipart && isMultipartRequest(req))) return req;
    const maxBytes = resolveJsonMaxBytes(cfg);
    if (rejectDeclaredBodyLength(req, maxBytes, { requireLength: false })) {
        throw new BodyTooLargeError();
    }
    return withCappedBody(req, maxBytes);
}

/** The JSON body read behind the byte cap; throws `BodyTooLargeError` (413) past it, null when malformed. */
async function readCappedJson(req: Request, maxBytes: number): Promise<unknown> {
    if (rejectDeclaredBodyLength(req, maxBytes, { requireLength: false })) {
        throw new BodyTooLargeError();
    }
    const text = await readBoundedText(req.clone(), maxBytes);
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

/**
 * Built-in module: pre-parses JSON bodies into `ctx.body` exactly once.
 *
 * Uses `req.clone().json()` so the original `Request` stays unconsumed —
 * un-migrated handlers that still call `await req.json()` themselves
 * continue to work. The `clone()` contract requires the body not to
 * have been read yet, which is true at the point this `before` runs.
 *
 * Content-type aware: only `application/json` (with optional charset)
 * is parsed. Multipart, text, form-urlencoded, and missing content-type
 * all short-circuit to `ctx.body = null` without cloning the body —
 * avoiding wasted work and keeping non-JSON request bodies fully
 * available to the handler.
 *
 * Size cap: every non-multipart body (any content-type) is capped (route
 * `bodyParse.maxBytes`, else env `API_JSON_MAX_BYTES`, else 1 MiB). This runs
 * before auth, so an anonymous client cannot make the server buffer an
 * unbounded body: a declared size past the cap throws `BodyTooLargeError`
 * (413), and `ctx.req` (handed to the handler) is swapped for a request with
 * a capped stream, so handlers reading the body themselves get the same 413.
 * Content-Length is not required (the stream is counted). Multipart bodies
 * are capped too, unless the route opts in with `bodyParse.multipart: true`
 * (only `/api/upload`, which enforces its own cap).
 *
 * Null-safe by design: malformed JSON, missing/non-JSON content-type,
 * multipart bodies, and zero-length bodies all set `ctx.body = null`
 * rather than throwing. A throw here would crash routes that legitimately
 * accept non-JSON payloads (e.g. `/upload`, `/import`, magic-link forms).
 *
 * Caveat: a request with literal JSON `null` as its body produces
 * `ctx.body = null`, indistinguishable from "no body / non-JSON". Routes
 * that need to distinguish must read `ctx.req` directly. In practice no
 * route accepts literal `null` as a meaningful payload.
 */
export const bodyParse: MiddlewareModule<BodyParseConfig | undefined> = {
    name: "bodyParse",
    async before(ctx, cfg) {
        const ct = (ctx.req.headers.get("content-type") ?? "").toLowerCase();
        const cl = ctx.req.headers.get("content-length");

        const isMultipart = ct.startsWith("multipart/form-data");
        // Only a route that opts in (`bodyParse.multipart`, e.g. /api/upload,
        // which enforces its own session-first stream cap) gets its multipart
        // body untouched. Everywhere else the content-type is client-chosen:
        // a "multipart" body sent to a JSON route is capped like any other.
        ctx.req = capRequestBodyFor(ctx.req, cfg);
        const maxBytes = resolveJsonMaxBytes(cfg);

        if (isMultipart) {
            ctx.body = null;
            return;
        }

        // Explicit zero-length: skip entirely. Cloning a zero-length
        // body and then trying to parse it can produce undefined
        // behavior on some Web Streams implementations.
        if (cl === "0") {
            ctx.body = null;
            return;
        }

        // Only attempt to parse when the request is declared as JSON.
        // Anything else (text/plain, x-www-form-urlencoded, missing
        // header) leaves the body unread for the handler to consume.
        if (!ct.startsWith("application/json")) {
            ctx.body = null;
            return;
        }

        // Malformed JSON despite the application/json header stays null
        // (the handler can still re-read the original request); an
        // oversized body throws 413.
        ctx.body = await readCappedJson(ctx.req, maxBytes);
    },
};
