import { NextResponse } from "next/server";
import { sanitizeDbError } from "./sanitizeDbError";
import { resolveErrorStatus } from "./resolveErrorStatus";

type HandlerFunction = (req: Request) => Promise<any>;

interface Handlers {
    GET?: HandlerFunction;
    POST?: HandlerFunction;
    PUT?: HandlerFunction;
    DELETE?: HandlerFunction;
}

/**
 * Wraps Next.js route handlers with consistent JSON responses and error handling.
 *
 * Response contract:
 * - **Plain object return** → wrapped in `{ err: false, ...result }` as a JSON response.
 * - **`Response` / `NextResponse` return** → passed through unchanged. All headers
 *   (including `Set-Cookie`) and the body survive the chain unmodified.
 * - **Thrown error** → caught, sanitized, and returned as `{ err: true, message }` with
 *   the appropriate HTTP status code (see `UserFacingError` and `resolveErrorStatus`).
 * - **Unsupported method** → returns 405 Method Not Allowed.
 */
function apiHandler(handlers: Handlers) {
    return async function (req: Request) {
        const method = req.method as keyof Handlers;

        if (!handlers[method]) {
            return NextResponse.json(
                { err: true, message: "Method Not Allowed" },
                { status: 405 }
            );
        }

        try {
            const result = await handlers[method]!(req);
            // Pass through Response / NextResponse returns unchanged so that
            // handlers which set custom headers (e.g. Set-Cookie) or use a
            // non-JSON content type are not re-wrapped and lose those headers.
            if (result instanceof Response) {
                return result;
            }
            return NextResponse.json({
                err: false,
                ...result,
            });
        } catch (error) {
            console.error("error", error);
            return NextResponse.json(
                {
                    err: true,
                    message: sanitizeDbError(error),
                },
                { status: resolveErrorStatus(error) }
            );
        }
    };
}

export { apiHandler };
