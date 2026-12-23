// Audited operator billing actions (platform billing, SYSTEM owner only).
//
// POST /api/admin/billing/actions/<action>
//   action: comp-subscription | cancel-subscription | confirm-provider-cancelled | mark-invoice-paid |
//           void-invoice | refund-invoice | reactivate-tenant
// Body: target id(s), `expectedStatus` (compare-and-set) and a non-empty
// `reason`; see packages/payments/README.md "Operator billing actions".
// A stale/double submit returns 200 with `result.applied: false`.

import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { isRecord } from "@moix197/helpers";
import { runBillingAdminAction } from "@moix197/payments/server";
import { billingActionDeps, requireBillingOperator } from "@/lib/billingAdmin";

function actionFromUrl(url: string): string {
    const segments = new URL(url).pathname.split("/").filter(Boolean);
    return segments[segments.length - 1] ?? "";
}

async function runAction(req: Request) {
    const operator = await requireBillingOperator(req);
    const body: unknown = await req.json().catch(() => ({}));
    // The actions check every field; a body that is no object has none.
    const fields = isRecord(body) ? body : undefined;
    const result = await runBillingAdminAction(actionFromUrl(req.url), fields, operator, billingActionDeps());
    return {
        result,
        message: result.applied
            ? "Billing action applied."
            : "No change: the target is not in the expected status.",
    };
}

export const POST = apiHandler({ POST: runAction });
