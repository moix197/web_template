import type { MiddlewareModule } from "../types";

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
export const bodyParse: MiddlewareModule = {
    name: "bodyParse",
    async before(ctx) {
        const ct = (ctx.req.headers.get("content-type") ?? "").toLowerCase();
        const cl = ctx.req.headers.get("content-length");

        // Multipart bodies must remain unread so handlers can call
        // `req.formData()` / `req.body` on the original request.
        if (ct.startsWith("multipart/form-data")) {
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

        try {
            ctx.body = await ctx.req.clone().json();
        } catch {
            // Malformed JSON despite the application/json header.
            // Leave as null rather than throwing — the handler can
            // still re-read the original request if it wants the raw
            // bytes.
            ctx.body = null;
        }
    },
};
