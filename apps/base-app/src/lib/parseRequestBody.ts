import type { z } from "zod";
import { UserFacingError } from "@moix197/next-server";

/** Same shape as `UserFacingError`'s key variant (not exported by next-server). */
export interface BodyErrorOptions {
    key: string;
    args?: Record<string, unknown>;
    statusCode?: number;
}

/**
 * Parses a route's JSON body with a Zod schema and returns the typed output.
 * On failure the FIRST issue (schema key order; a non-object body yields one
 * root issue) is mapped by `toError` to the route's existing error, so each
 * route keeps its current keys and status codes. Call it inside the handler,
 * after auth, and never spread the result into a DB query.
 */
export function parseRequestBody<S extends z.ZodType>(
    schema: S,
    body: unknown,
    toError: (issue: z.core.$ZodIssue) => BodyErrorOptions,
): z.output<S> {
    const result = schema.safeParse(body);
    if (!result.success) {
        const [firstIssue] = result.error.issues;
        // A failed parse always carries an issue.
        if (!firstIssue) throw result.error;
        throw new UserFacingError(toError(firstIssue));
    }
    return result.data;
}
