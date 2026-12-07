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
import { getAuthToken } from "./token";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import type {
    ForwardedModels,
    ItemLookup,
    SessionUserRecord,
    VerifiedSessionUser,
} from "../types";

// next-server's PUBLIC_HTTP_ERROR_BRAND (registry symbol, same key): this
// client-reachable module must not import the next-server entry point.
const PUBLIC_HTTP_ERROR_BRAND = Symbol.for("@moix197/next-server/publicHttpError");

/** Generic rejection for every session failure, so callers can't probe why. */
export const SESSION_REJECTED_MESSAGE =
    "You need to be logged in to perform this action.";

/**
 * Every session rejection. A branded next-server "public HTTP error" (this
 * client-reachable module never imports the next-server entry point):
 * answered as HTTP 401 `{ err, message, code: "session_invalid" }` and the
 * client fetch layer signs the user out. A permission denial never carries
 * this code.
 */
export class SessionRejectedError extends Error {
    readonly [PUBLIC_HTTP_ERROR_BRAND] = true as const;
    readonly expose = true;
    readonly statusCode = SESSION_INVALID_STATUS;
    readonly code = SESSION_INVALID_CODE;
    readonly translationKey = "errors.sessionInvalid";

    constructor() {
        super(SESSION_REJECTED_MESSAGE);
        this.name = "SessionRejectedError";
    }
}

/** `users.role` value that blocks sign-in and every authenticated request. */
export const BANNED_SYSTEM_ROLE = "banned";

export function isBannedSystemRole(role: unknown): boolean {
    return role === BANNED_SYSTEM_ROLE;
}

/**
 * Filter for the token's `users` record. Uses the immutable `_id` (token.id),
 * not `account`, so a deleted-then-recreated account never revives old tokens.
 */
export function sessionUserFilter(token: unknown): { _id: string } | null {
    const id = readProperty(token, "id");
    return isObjectIdString(id) ? { _id: id } : null;
}

async function findSessionUser(
    filter: { _id: string },
    models: ForwardedModels | undefined,
    checkIfItemExistsOnDb: ItemLookup,
): Promise<SessionUserRecord | null> {
    try {
        return await checkIfItemExistsOnDb({
            category: "users",
            models,
            data: { ...filter },
            skipNotFound: true,
        });
    } catch (error) {
        // Fail closed: an unreachable DB must not fall back to the token role.
        // Plain error (500), not SessionRejectedError: an outage must not sign users out.
        console.error("[auth] Session user lookup failed:", error);
        throw new Error(SESSION_REJECTED_MESSAGE);
    }
}

/**
 * Returns the decoded token with `role` replaced by the CURRENT `users.role`.
 * Throws `SESSION_REJECTED_MESSAGE` when there is no token, the user no
 * longer exists, the user is banned, or the lookup fails.
 */
export async function verifySessionUser<T extends object>({
    token,
    models = config.basicModels,
    checkIfItemExistsOnDb = config?.checkIfItemExistsOnDb,
}: {
    token: T | null | undefined;
    models?: ForwardedModels;
    checkIfItemExistsOnDb?: ItemLookup | null;
}): Promise<VerifiedSessionUser<T>> {
    const filter = sessionUserFilter(token);
    if (!token || !filter) throw new SessionRejectedError();
    if (!checkIfItemExistsOnDb) {
        throw new Error("Server misconfiguration: missing checkIfItemExistsOnDb.");
    }
    const user = await findSessionUser(filter, models, checkIfItemExistsOnDb);
    if (!user || isBannedSystemRole(user.role)) {
        throw new SessionRejectedError();
    }
    // `id: filter._id` re-states token.id (the same string) so the type carries it.
    return { ...token, id: filter._id, role: user.role ?? null };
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
    models?: ForwardedModels;
    checkIfItemExistsOnDb?: ItemLookup | null;
}) {
    const token = await getAuthToken({ req, secret });
    return verifySessionUser({ token, models, checkIfItemExistsOnDb });
}
