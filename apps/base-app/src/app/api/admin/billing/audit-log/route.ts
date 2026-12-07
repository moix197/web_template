// Read-only, paginated SYSTEM audit log (newest first). SYSTEM owner only.
//
// GET /api/admin/billing/audit-log?targetTenantId=&targetId=&action=&from=&to=&_limit=&_offset=
// Always pinned to SYSTEM_TENANT_ID; `_limit` capped at 100 (see
// parseAuditLogListQuery). `hasMore` comes from fetching one extra row.

import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getDataFromDb, parseAuditLogListQuery } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";
import { requireBillingOperator, requireSystemTenantId } from "@/lib/billingAdmin";

async function listAuditLog(req: Request) {
    await requireBillingOperator(req);
    const { searchParams } = new URL(req.url);
    const { filter, limit, skip } = parseAuditLogListQuery(searchParams, requireSystemTenantId());
    const rows = await getDataFromDb({
        category: "auditLogs",
        data: filter,
        models: basicModels,
        sort: { createdAt: -1 },
        limit: limit + 1,
        skip,
    });
    return {
        result: {
            value: (rows ?? []).slice(0, limit),
            hasMore: (rows ?? []).length > limit,
            limit,
            offset: skip,
        },
    };
}

export const GET = apiHandler({ GET: listAuditLog });
