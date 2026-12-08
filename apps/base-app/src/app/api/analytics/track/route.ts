import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext, UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { basicConfigs } from "@/data/config/configs";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { addItemToDb, getDataFromDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import {
    writeUserActivity,
    circuitBreaker,
} from "@moix197/observability/server";

/**
 * Client-side event ingestion endpoint.
 *
 * Accepts a batch of `{ events }` (no client helper exists yet; the old
 * unused `trackEvent` utility was removed because it never sent
 * `activeTenant._id`).
 * Server always sets `source: "client"` — any client-sent value is
 * overwritten. The body names the active workspace (`activeTenant._id`,
 * like /api/create); `tenantId` / `userTenantId` / `userId` come from the
 * caller's ACTIVE membership in it, verified by the auth middleware, never
 * from event fields. Events are stored tenant-scoped (`tenantId` is required
 * by the userActivity model), so a caller without that membership is rejected.
 *
 * Max 50 events per request; returns 400 if exceeded.
 */

const MAX_EVENTS_PER_REQUEST = 50;

/** Actions allowed for client-side tracking. "view" is stripped. */
const ALLOWED_ACTIONS = new Set(["create", "update", "delete", "customAction"]);

interface ClientEvent {
    name: string;
    action?: string;
    props?: Record<string, unknown>;
    // Fields that will be stripped / overridden:
    source?: string;
    tenantId?: string;
    userTenantId?: string;
}

interface TrackRequestBody {
    events: ClientEvent[];
    activeTenant?: { _id?: unknown };
}

async function trackRoute(): Promise<{ received: number }> {
    const ctx = getRequestContext();
    const body = ctx.body as TrackRequestBody;

    // Validate events array
    if (!Array.isArray(body?.events)) {
        throw new UserFacingError({ key: "errors.eventsArrayRequired", statusCode: 400 });
    }

    if (body.events.length > MAX_EVENTS_PER_REQUEST) {
        throw new UserFacingError({
            key: "errors.tooManyEvents",
            args: { max: MAX_EVENTS_PER_REQUEST, received: body.events.length },
            statusCode: 400,
        });
    }

    if (body.events.length === 0) {
        return { received: 0 };
    }

    // Server-derived values — NEVER from request body. tenantRoles ["*"]
    // accepts any role but a missing membership too: reject that here.
    const member = requireRouteUserTenant(ctx);
    const tenantId = member.tenantId._id.toString();
    const userTenantId = member._id.toString();
    const userId = member.userId.toString();

    const deps = {
        getDataFromDb,
        addItemToDb,
        circuitBreaker,
        validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
        models: basicModels,
        configs: basicConfigs,
    };

    const writes: Promise<unknown>[] = [];

    for (const event of body.events) {
        // Destructure to strip server-controlled fields
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { source: _source, tenantId: _tenantId, userTenantId: _userTenantId, ...safeEvent } = event;

        // Skip events without a name
        if (!safeEvent.name) continue;

        // Determine action: strip "view", validate against allowlist, default to "create"
        let action = safeEvent.action ?? "create";
        if (action === "view") {
            action = "create"; // "view" is not a valid action — downgrade to "create"
        }
        if (!ALLOWED_ACTIONS.has(action)) {
            action = "create"; // fallback for invalid actions
        }

        // Awaited below: on serverless a pending write dies with the response.
        writes.push(writeUserActivity(
            {
                requestId: ctx.requestId || undefined,
                tenantId,
                userTenantId,
                userId,
                category: safeEvent.name,
                action,
                source: "client", // Always server-set
                metadata: safeEvent.props,
            },
            deps,
        ));
    }

    await settleActivityWrites(writes);
    return { received: writes.length };
}

/** Waits for every write; a failed one is logged and never fails the request. */
async function settleActivityWrites(writes: Promise<unknown>[]): Promise<void> {
    const results = await Promise.allSettled(writes);
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) {
        console.error(`[analytics/track] ${failed} of ${results.length} activity writes failed`);
    }
}

export const POST = apiHandler(
    { POST: trackRoute },
    {
        auth: {
            action: "create",
            systemRoles: ["owner", "user"],
            // No per-category permission check — analytics writes are self-reports.
            // Any role, but the membership lookup is pinned to the active tenant.
            tenantRoles: ["*"],
            tenantIdFrom: (ctx) => {
                const id = (ctx.body as TrackRequestBody | null)?.activeTenant?._id;
                return typeof id === "string" ? id : undefined;
            },
        },
        rateLimit: {
            strategy: "fixed-window",
            prefix: "analytics-track",
            limit: 200,
            windowMs: 60_000,
            keyBy: ["userTenantId"],
        },
    },
);
