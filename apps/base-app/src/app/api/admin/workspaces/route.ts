// System-owner workspace creation (SYSTEM owner only), for hidden industries.
//
// GET  /api/admin/workspaces -> { industries }: every enabled, non-legacy,
//      non-system industry, `internal` ones included (operatorIndustryOptions).
// POST /api/admin/workspaces { data: { name, industry, language?, timezone? } }
//      -> { value, created }. A retry of the caller's own workspace returns it
//      with `created: false`; a slug owned by anyone else is 409.
// Logic: lib/operatorWorkspaces.ts. The client is invited afterwards through
// the existing invite flow.

import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { ITEM_WRITE_JSON_MAX_BYTES } from "@/lib/boundedRequestBody";
import { requireBillingOperator, requireSystemOwner } from "@/lib/billingAdmin";
import { createWorkspaceAsOperator } from "@/lib/operatorWorkspaces";
import { operatorIndustryOptions } from "@/industries/industryOptions";

async function listIndustries(req: Request) {
    await requireBillingOperator(req);
    return { industries: operatorIndustryOptions() };
}

async function createWorkspace(req: Request) {
    const auth = await requireSystemOwner(req);
    const body: unknown = await req.json().catch(() => null);
    return createWorkspaceAsOperator({ ...auth, body });
}

export const GET = apiHandler({ GET: listIndustries });
export const POST = apiHandler(
    { POST: createWorkspace },
    { bodyParse: { maxBytes: ITEM_WRITE_JSON_MAX_BYTES } },
);
