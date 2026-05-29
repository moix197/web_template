import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext, UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { basicConfigs } from "@/data/config/configs";
import { addItemToDb, getDataFromDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import {
    writeUserActivity,
    circuitBreaker,
} from "@moix197/observability/server";

/**
 * Client-side event ingestion endpoint.
 *
 * Accepts a batch of events from the `trackEvent` client utility.
 * Server always sets `source: "client"` — any client-sent value is
 * overwritten. `tenantId` and `userTenantId` are derived from the
 * authenticated context, never from the request body.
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
}

async function trackRoute(): Promise<{ received: number }> {
    const ctx = getRequestContext();
    const body = ctx.body as TrackRequestBody;
    const { userTenant } = ctx;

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

    // Server-derived values — NEVER from request body
    const tenantId = userTenant?.tenantId?._id?.toString?.() ?? userTenant?.tenantId?._id;
    const userTenantId = userTenant?._id?.toString?.() ?? userTenant?._id;
    const userId = userTenant?.userId?.toString?.() ?? userTenant?.userId;

    const deps = {
        getDataFromDb,
        addItemToDb,
        circuitBreaker,
        validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
        models: basicModels,
        configs: basicConfigs,
    };

    let received = 0;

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

        // Fire-and-forget — do not await
        void writeUserActivity(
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
        );

        received++;
    }

    return { received };
}

// TODO: Add routeConfig.rateLimit when @moix197/rate-limit package lands.
// Planned config: { strategy: "fixed-window", limit: 200, windowMs: 60_000, keyBy: ["userTenantId"] }
export const POST = apiHandler(
    { POST: trackRoute },
    {
        auth: {
            action: "create",
            systemRoles: ["owner", "user"],
            // No per-category permission check — analytics writes are self-reports
        },
    },
);
