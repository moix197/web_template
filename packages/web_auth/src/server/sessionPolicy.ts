/**
 * Session lifetime and system-role freshness policy.
 *
 * Authorization never trusts the JWT role: `requireUserWithRole` /
 * `getVerifiedSessionUser` re-read `users` on every request. The role cached
 * in the JWT only feeds the client session (UI display); the `jwt` callback
 * re-reads it from the same record at most once per refresh interval
 * (timestamp stored in `token.roleCheckedAt`).
 * Pure + DI: the caller passes env values and the users model.
 */
import { sessionUserFilter } from "./sessionUser";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

export const DEFAULT_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
export const DEFAULT_ROLE_REFRESH_SECONDS = 5 * 60;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
    const value = Number(raw);
    return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** `AUTH_SESSION_MAX_AGE_SECONDS`, default 7 days. */
export function resolveSessionMaxAgeSeconds(raw?: string): number {
    return parsePositiveInt(raw, DEFAULT_SESSION_MAX_AGE_SECONDS);
}

/** `AUTH_ROLE_REFRESH_SECONDS`, default 5 minutes. */
export function resolveRoleRefreshSeconds(raw?: string): number {
    return parsePositiveInt(raw, DEFAULT_ROLE_REFRESH_SECONDS);
}

/** `users` model slice: `findOne` by `_id` (a Mongoose query is thenable). */
export type UsersModel = {
    findOne: (filter: Record<string, unknown>) => PromiseLike<{ role?: string | null } | null>;
};

/**
 * Re-reads `role` from the users collection when the cached value is older
 * than `refreshSeconds`. A deleted user ends with `role: null`, which every
 * system-role gate rejects. On a DB error the token is returned unchanged
 * (without bumping the timestamp) so the next request retries.
 */
export async function refreshTokenRole<T extends object>(
    token: T,
    usersModel: UsersModel,
    refreshSeconds: number,
    now: number = Date.now(),
): Promise<T> {
    const checkedAt = Number(readProperty(token, "roleCheckedAt"));
    if (Number.isFinite(checkedAt) && now - checkedAt < refreshSeconds * 1000) {
        return token;
    }
    // Same `users` record (by _id) the per-request guard reads.
    const filter = sessionUserFilter(token);
    if (!filter) {
        return { ...token, role: null, roleCheckedAt: now };
    }
    try {
        const user = await usersModel.findOne(filter);
        return { ...token, role: user?.role ?? null, roleCheckedAt: now };
    } catch (error) {
        console.error("[auth] Failed to refresh system role:", error);
        return token;
    }
}
