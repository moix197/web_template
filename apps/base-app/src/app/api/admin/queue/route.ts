// System-owner-only queue inspection endpoint for the Queue Management dashboard.
//
// Auth: Inline `requireUserWithRole({ allowedSystemRoles: ["owner"], category: "userTenants",
// populate: { path: "tenantId" } })` — same pattern as other admin routes. We do NOT
// migrate this to `routeConfig.auth` because the framework's authMiddleware would
// require a `tenantIdFrom` selector that mostly duplicates the explicit SYSTEM_TENANT_ID
// pin used here. Inline keeps the system-tenant pin obvious at the call site.
//
// Degrades gracefully: when Redis is unavailable, returns 200 with `available: false`
// so the dashboard can render a degraded state rather than a fetch error spinner.

import { requireSystemTenantId } from "@/lib/systemTenant";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import {
    QueueManager,
    isRedisHealthy,
    VALID_QUEUE_NAMES,
    isValidQueueName,
} from "@moix197/queue/server";
import type { SanitizedJobSummary } from "@moix197/queue";

interface QueueListResponse {
    queues: SanitizedJobSummary[];
    activeCount: number;
    available: boolean;
    queueNames: readonly string[];
}

async function listQueueState(req: Request): Promise<{
    result: QueueListResponse;
}> {
    await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner"],
        secret: getSessionSecret(),
        category: "userTenants",
        models: basicModels,
        data: { tenantId: requireSystemTenantId() },
        populate: { path: "tenantId" },
    });

    // Validate queue-name input against the allowlist BEFORE issuing Redis
    // commands. Arbitrary strings must never reach BullMQ's queue lookup.
    const { searchParams } = new URL(req.url);
    const queueNameParam = searchParams.get("queueName");
    if (queueNameParam !== null && !isValidQueueName(queueNameParam)) {
        throw new UserFacingError({
            key: "errors.invalidQueueName",
            args: { validNames: VALID_QUEUE_NAMES.join(", ") },
            statusCode: 400,
        });
    }

    // Graceful degradation when Redis is unavailable — the dashboard
    // renders an empty state rather than a 5xx spinner. We return 200 so
    // the polling hook keeps polling and recovers automatically once Redis
    // is healthy again.
    const healthy = await isRedisHealthy().catch(() => false);
    if (!healthy) {
        return {
            result: {
                queues: [],
                activeCount: 0,
                available: false,
                queueNames: VALID_QUEUE_NAMES,
            },
        };
    }

    const queueNames = queueNameParam
        ? [queueNameParam]
        : await QueueManager.getQueueNames();

    const jobs: SanitizedJobSummary[] = [];
    for (const name of queueNames) {
        const batch = await QueueManager.getJobsByQueue(name).catch(() => []);
        jobs.push(...batch);
    }

    const activeCount = await QueueManager.getActiveJobCount().catch(() => 0);

    return {
        result: {
            queues: jobs,
            activeCount,
            available: true,
            queueNames: VALID_QUEUE_NAMES,
        },
    };
}

export const GET = apiHandler({ GET: listQueueState });
