/**
 * Per-request session verification against the `users` collection.
 *
 * The JWT cookie is only proof that the user signed in once; it is never the
 * source of truth for "may this user still act" or "which system role does
 * this user have". Every server path that grants access re-reads the user by
 * primary key (one `_id` lookup, default unique index) so bans, demotions and
 * deletions apply on the very next request. No cache by design.
 */
import { config } from "../../config";
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { SESSION_INVALID_CODE, SESSION_INVALID_STATUS } from "@moix197/helpers/src/sessionInvalid";
import { UserFacingError } from "@moix197/next-server";
import { getAuthToken } from "./token";

/** Generic rejection for every session failure, so callers can't probe why. */
export const SESSION_REJECTED_MESSAGE =
    "You need to be logged in to perform this action.";

/**
 * Every session rejection. Answered as HTTP 401 `{ err, message, code:
 * "session_invalid" }` so the client fetch layer signs the user out; a
 * permission denial (plain 403/500) never carries this code.
 */
export class SessionRejectedError extends UserFacingError {
    constructor() {
        super({ key: "errors.sessionInvalid", statusCode: SESSION_INVALID_STATUS, code: SESSION_INVALID_CODE });
        this.message = SESSION_REJECTED_MESSAGE;
        this.name = "SessionRejectedError";
    }
}

/** `users.role` value that blocks sign-in and every authenticated request. */
export const BANNED_SYSTEM_ROLE = "banned";

type ItemLookup = (args: any) => Promise<any>;

export function isBannedSystemRole(role: unknown): boolean {
    return role === BANNED_SYSTEM_ROLE;
}

/**
 * Filter for the token's `users` record. Uses the immutable `_id` (token.id),
 * not `account`, so a deleted-then-recreated account never revives old tokens.
 */
export function sessionUserFilter(token: unknown): { _id: string } | null {
    const id = (token as { id?: unknown } | null)?.id;
    return isObjectIdString(id) ? { _id: id } : null;
}

async function findSessionUser(
    filter: { _id: string },
    models: any,
    checkIfItemExistsOnDb: ItemLookup,
) {
    try {
        return await checkIfItemExistsOnDb({
            category: "users",
            models,
            data: { ...filter },
            skipNotFound: true,
        });
    } catch (error) {
        // Fail closed: an unreachable DB must not fall back to the token role.
        // 503 without the session_invalid code: an outage must not sign users out.
        console.error("[auth] Session user lookup failed:", error);
        const unavailable = new UserFacingError({ key: "errors.connectionError", statusCode: 503 });
        unavailable.message = SESSION_REJECTED_MESSAGE;
        throw unavailable;
    }
}

/**
 * Returns the decoded token with `role` replaced by the CURRENT `users.role`.
 * Throws `SESSION_REJECTED_MESSAGE` when there is no token, the user no
 * longer exists, the user is banned, or the lookup fails.
 */
export async function verifySessionUser<T extends Record<string, any>>({
    token,
    models = config.basicModels,
    checkIfItemExistsOnDb = config?.checkIfItemExistsOnDb,
}: {
    token: T | null | undefined;
    models?: any;
    checkIfItemExistsOnDb?: ItemLookup;
}): Promise<T & { role: string | null }> {
    const filter = sessionUserFilter(token);
    if (!token || !filter) throw new SessionRejectedError();
    if (!checkIfItemExistsOnDb) {
        throw new Error("Server misconfiguration: missing checkIfItemExistsOnDb.");
    }
    const user = await findSessionUser(filter, models, checkIfItemExistsOnDb);
    if (!user || isBannedSystemRole(user.role)) {
        throw new SessionRejectedError();
    }
    return { ...token, role: user.role ?? null };
}

/**
 * Decodes the session cookie and verifies it against the DB. Use this (or
 * `requireUserWithRole`) anywhere a route trusts the session identity;
 * never `getAuthToken` alone.
 */
export async function getVerifiedSessionUser({
    req,
    secret = config.secret,
    models,
    checkIfItemExistsOnDb,
}: {
    req: Request;
    secret?: string;
    models?: any;
    checkIfItemExistsOnDb?: ItemLookup;
}) {
    const token = await getAuthToken({ req, secret });
    return verifySessionUser({ token, models, checkIfItemExistsOnDb });
}
