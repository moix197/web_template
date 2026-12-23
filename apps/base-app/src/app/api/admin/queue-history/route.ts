// System-owner-only endpoint for querying persisted queueJobHistory records.
//
// Auth: `requireSystemOwner` (system role owner AND an active owner membership of the
// SYSTEM tenant), the same guard every admin route uses.
//
// Returns paginated queueJobHistory records from MongoDB via `getDataFromDb`.
// Supports optional filters: queueName, status, date range.

import { requireSystemOwner } from "@/lib/billingAdmin";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, type DbDocument } from "@moix197/db/server";
import type { MongoFilter } from "@moix197/helpers";
import { redactJobHistoryRecord } from "@moix197/queue/server";

async function listQueueHistory(req: Request): Promise<{
    result: { value: DbDocument[]; total?: number };
}> {
    await requireSystemOwner(req);

    const { searchParams } = new URL(req.url);

    // Build filter
    // Note: queueJobHistory records span multiple tenants (each record
    // stores the tenantId of the job's originating tenant). This
    // system-owner-only route intentionally queries cross-tenant data —
    // the same pattern as the /api/admin/queue route which reads
    // cross-tenant state from Redis. An optional tenantId query param
    // lets the admin narrow results to a single tenant.
    const filter: MongoFilter = {};

    const tenantId = searchParams.get("tenantId");
    if (tenantId) filter.tenantId = tenantId;

    const queueName = searchParams.get("queueName");
    if (queueName) filter.queueName = queueName;

    const status = searchParams.get("status");
    if (status) filter.status = status;

    // Date range filters
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (from || to) {
        const completedAt: { $gte?: Date; $lte?: Date } = {};
        filter.completedAt = completedAt;
        if (from) completedAt.$gte = new Date(from);
        if (to) completedAt.$lte = new Date(to);
    }

    // Pagination
    const limit = Math.min(
        parseInt(searchParams.get("_limit") || "25", 10),
        100,
    );
    const offset = parseInt(searchParams.get("_offset") || "0", 10);

    const records = await getDataFromDb<DbDocument>({
        models: basicModels,
        category: "queueJobHistory",
        data: filter,
        sort: { completedAt: -1 },
        limit,
        skip: offset,
    });

    return {
        result: {
            // Rows written before the job-secret list existed may still hold them.
            value: (records || []).map(redactJobHistoryRecord),
        },
    };
}

export const GET = apiHandler({ GET: listQueueHistory });
