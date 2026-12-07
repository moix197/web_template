// One tenant's PLATFORM billing (SYSTEM owner only), for the billing operator page.
//
// GET /api/admin/billing/tenant-overview?tenantId=&_limit=&_offset=
// `tenantId`: ObjectId string. `_limit` 1-50 (default 20), `_offset` 0-5000:
// invoice page, newest first (`hasMore` from one extra row). Returns the
// tenant summary, its platform subscriptions (max 50) and that invoice page,
// all through field whitelists. Logic: getTenantBillingOverview
// (@moix197/payments billingAdminReads).

import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getTenantBillingOverview } from "@moix197/payments/server";
import { billingReadDeps, requireBillingOperator } from "@/lib/billingAdmin";

async function tenantOverview(req: Request) {
    const operator = await requireBillingOperator(req);
    const { searchParams } = new URL(req.url);
    return { result: await getTenantBillingOverview(searchParams, operator, billingReadDeps()) };
}

export const GET = apiHandler({ GET: tenantOverview });
