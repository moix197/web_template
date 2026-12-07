// Operator tenant search (SYSTEM owner only), for the billing operator page.
//
// GET /api/admin/billing/tenants?q=
// `q`: 2-100 chars, matched against name (escaped, case-insensitive
// substring), slug (escaped prefix) and id (exact or >= 4-hex prefix). At most
// 20 results; each is { _id, name, slug, status, industry, createdAt } only.
// Logic: searchTenantsForOperator (@moix197/payments billingAdminReads).

import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { searchTenantsForOperator } from "@moix197/payments/server";
import { billingReadDeps, requireBillingOperator } from "@/lib/billingAdmin";

async function searchTenants(req: Request) {
    const operator = await requireBillingOperator(req);
    const { searchParams } = new URL(req.url);
    return { result: { value: await searchTenantsForOperator(searchParams, operator, billingReadDeps()) } };
}

export const GET = apiHandler({ GET: searchTenants });
