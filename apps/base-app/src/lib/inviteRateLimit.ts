// Abuse limits for /api/generateWorkspaceInvite (each call sends an email).
// The route's routeConfig.rateLimit bounds one membership; these bound a whole
// tenant (many owners) and one user across all tenants they own. Both are
// durable (shared across serverless instances; fail closed on store errors).
import { rateLimit } from "@moix197/rate-limit/server";
import type { RateLimitDeps } from "@moix197/rate-limit/server";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const INVITES_PER_TENANT_PER_DAY = 100;
export const INVITES_PER_USER_PER_HOUR = 50;

/** Throws `RateLimitError` (429) when the tenant or the inviting user is over budget. */
export async function consumeWorkspaceInviteBudget(
    req: Request,
    { tenantId, userId }: { tenantId: string; userId: string },
    deps?: RateLimitDeps,
): Promise<void> {
    await rateLimit(
        req,
        {
            strategy: "fixed-window",
            prefix: "invite-tenant",
            key: tenantId,
            limit: INVITES_PER_TENANT_PER_DAY,
            windowMs: DAY_MS,
            durable: true,
            pinDurableStore: true,
        },
        deps,
    );
    await rateLimit(
        req,
        {
            strategy: "fixed-window",
            prefix: "invite-user",
            key: userId,
            limit: INVITES_PER_USER_PER_HOUR,
            windowMs: HOUR_MS,
            durable: true,
            pinDurableStore: true,
        },
        deps,
    );
}
