import { NextResponse } from "next/server";
import { parseAcceptLanguage, runWithLocale, getRequestLocale, serverT } from "@moix197/i18n/server";
import { sanitizeDbError } from "./sanitizeDbError";
import { resolveErrorStatus } from "./resolveErrorStatus";
import { toErrorBody } from "./toErrorBody";

type HandlerResult = Response | Record<string, unknown> | null | undefined | void;

type HandlerFunction = (req: Request) => Promise<HandlerResult>;

interface Handlers {
    GET?: HandlerFunction;
    POST?: HandlerFunction;
    PUT?: HandlerFunction;
    DELETE?: HandlerFunction;
}

const HANDLER_METHODS = ["GET", "POST", "PUT", "DELETE"] as const satisfies readonly (keyof Handlers)[];

/**
 * Wraps Next.js route handlers with consistent JSON responses and error handling.
 *
 * **Locale threading:** On every request, `apiHandler` reads `Accept-Language`,
 * resolves a supported locale via `parseAcceptLanguage`, and wraps the entire
 * handler execution in `runWithLocale(locale, fn)`. Any `UserFacingError` thrown
 * inside the handler (or deeper in the call stack) will be translated into the
 * request locale when the catch block calls `sanitizeDbError(error, locale)`.
 *
 * Route handlers that need the user's stored locale preference (rather than the
 * header locale) should call `refreshLocaleFromUserPreferences(userTenantId, tenantId)`
 * after `requireUserWithRole` succeeds — this updates the ALS store mid-request.
 * `apiHandler` itself does NOT call `requireUserWithRole` and does NOT perform
 * any JWT decode or auth lookup (CLAUDE.md invariant: all auth goes through
 * `requireUserWithRole` inside the route handler).
 *
 * Response contract:
 * - **Plain object return** → wrapped in `{ err: false, ...result }` as a JSON response.
 * - **`Response` / `NextResponse` return** → passed through unchanged. All headers
 *   (including `Set-Cookie`) and the body survive the chain unmodified.
 * - **Thrown error** → caught, sanitized, and returned as `{ err: true, message }` with
 *   the appropriate HTTP status code (see `UserFacingError` and `resolveErrorStatus`).
 * - **Unsupported method** → returns 405 Method Not Allowed (translated).
 */
function apiHandler(handlers: Handlers) {
    return async function (req: Request) {
        const method = HANDLER_METHODS.find((name) => name === req.method);

        // Resolve locale from Accept-Language header; default "en".
        // No auth logic performed here — this is a pure header parse.
        const acceptLanguage = req.headers.get("accept-language") ?? "";
        const locale = parseAcceptLanguage(acceptLanguage);

        const handler = method === undefined ? undefined : handlers[method];
        if (!handler) {
            return NextResponse.json(
                {
                    err: true,
                    message: serverT("errors.methodNotAllowed", {}, locale),
                },
                { status: 405 }
            );
        }

        return runWithLocale(locale, async () => {
            try {
                // `.call(handlers, ...)` keeps `this` as the handlers object, as the direct call did.
                const result = await handler.call(handlers, req);
                // Pass through Response / NextResponse returns unchanged so that
                // handlers which set custom headers (e.g. Set-Cookie) or use a
                // non-JSON content type are not re-wrapped and lose those headers.
                if (result instanceof Response) {
                    return result;
                }
                return NextResponse.json({
                    err: false,
                    ...(typeof result === "object" ? result : {}),
                });
            } catch (error) {
                console.error("error", error);
                // Read the locale from ALS — may have been updated by
                // refreshLocaleFromUserPreferences after the initial header parse.
                const requestLocale = getRequestLocale();
                const sanitized = sanitizeDbError(error, requestLocale);
                return NextResponse.json(
                    { err: true, ...toErrorBody(sanitized) },
                    { status: resolveErrorStatus(error) },
                );
            }
        });
    };
}

export { apiHandler };
