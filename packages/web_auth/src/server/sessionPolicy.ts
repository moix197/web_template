/**
 * Session lifetime and system-role freshness policy.
 *
 * The system role is cached in the JWT. To make bans/demotions take effect
 * without a DB hit per request, the `jwt` callback re-reads the user at most
 * once per refresh interval (timestamp stored in `token.roleCheckedAt`).
 * Pure + DI: the caller passes env values and the users model.
 */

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

type UsersModel = { findOne: (filter: Record<string, unknown>) => any };

/**
 * Re-reads `role` from the users collection when the cached value is older
 * than `refreshSeconds`. A deleted user ends with `role: null`, which every
 * system-role gate rejects. On a DB error the token is returned unchanged
 * (without bumping the timestamp) so the next request retries.
 */
export async function refreshTokenRole<T extends Record<string, any>>(
    token: T,
    usersModel: UsersModel,
    refreshSeconds: number,
    now: number = Date.now(),
): Promise<T> {
    const checkedAt = Number(token.roleCheckedAt);
    if (Number.isFinite(checkedAt) && now - checkedAt < refreshSeconds * 1000) {
        return token;
    }
    const account = token.account ?? token.email;
    if (typeof account !== "string" || !account) {
        return { ...token, role: null, roleCheckedAt: now };
    }
    try {
        const user = await usersModel.findOne({ account });
        return { ...token, role: user?.role ?? null, roleCheckedAt: now };
    } catch (error) {
        console.error("[auth] Failed to refresh system role:", error);
        return token;
    }
}
