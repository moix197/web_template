// System-owner-only endpoint for querying persisted userActivity records.
//
// Auth: Inline `requireUserWithRole({ allowedSystemRoles: ["owner"], category: "userTenants",
// populate: { path: "tenantId" } })` — same pattern as the queue-history admin route.
//
// Returns paginated userActivity records from MongoDB via `getDataFromDb`.
// Supports optional filters: tenantId, category, action, source, date range.

import { requireSystemTenantId } from "@/lib/systemTenant";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import { getDataFromDb, type DbDocument } from "@moix197/db/server";
import type { MongoFilter } from "@moix197/helpers";

async function listUserActivity(req: Request): Promise<{
    result: { value: DbDocument[]; total?: number };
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

    const { searchParams } = new URL(req.url);

    // Build filter
    // Note: userActivity records span multiple tenants (each record
    // stores the tenantId of the originating tenant). This
    // system-owner-only route intentionally queries cross-tenant data —
    // the same pattern as the /api/admin/queue-history route. An optional
    // tenantId query param lets the admin narrow results to a single tenant.
    const filter: MongoFilter = {};

    const tenantId = searchParams.get("tenantId");
    if (tenantId) filter.tenantId = tenantId;

    const category = searchParams.get("category");
    if (category) filter.category = category;

    const action = searchParams.get("action");
    if (action) filter.action = action;

    const source = searchParams.get("source");
    if (source) filter.source = source;

    // Date range filters
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (from || to) {
        const recordedAt: { $gte?: Date; $lte?: Date } = {};
        filter.recordedAt = recordedAt;
        if (from) recordedAt.$gte = new Date(from);
        if (to) recordedAt.$lte = new Date(to);
    }

    // Pagination
    const limit = Math.min(
        parseInt(searchParams.get("_limit") || "25", 10),
        100,
    );
    const offset = parseInt(searchParams.get("_offset") || "0", 10);

    const records = await getDataFromDb<DbDocument>({
        models: basicModels,
        category: "userActivity",
        data: filter,
        sort: { recordedAt: -1 },
        limit,
        skip: offset,
    });

    return {
        result: {
            value: records || [],
        },
    };
}

export const GET = apiHandler({ GET: listUserActivity });
