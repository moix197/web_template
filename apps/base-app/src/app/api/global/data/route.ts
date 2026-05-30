// Auth not migrated to middleware — this route is intentionally
// unauthenticated. It serves a fixed allow-list of public catalog
// categories (plans, paymentMethods, merchantAccounts) pinned to
// `process.env.SYSTEM_TENANT_ID`. Pre-migration there was no
// `requireUserWithRole` call to remove; adding `routeConfig.auth` would
// change observable behavior (anonymous reads → auth required), which
// is out of scope for Phase 7. See plans/API_MIDDLEWARE_FRAMEWORK.md
// Phase 7 entry for the full rationale.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db/server";

// Categories served from the platform-wide system tenant. Reads are intentionally
// unauthenticated at the category level (global plans/processors are catalogs)
// but are pinned to `process.env.SYSTEM_TENANT_ID` so a tenant-scoped caller
// cannot exfiltrate data from their own tenant via this endpoint.
export const VALID_SYSTEM_CATEGORIES = [
    "plans",
    "paymentMethods",
    "merchantAccounts",
] as const;

export type SystemCategory = (typeof VALID_SYSTEM_CATEGORIES)[number];

export function isValidSystemCategory(
    category: string,
): category is SystemCategory {
    return (VALID_SYSTEM_CATEGORIES as readonly string[]).includes(category);
}

// Shared with /api/getBulkData so both endpoints read system data with the
// exact same tenant scope and allow-list — a bulk entry for `system.plans`
// MUST return the same rows `/api/global/data?category=plans` returns.
export async function fetchSystemCategory(category: string): Promise<any[]> {
    if (!isValidSystemCategory(category)) {
        throw new UserFacingError({ key: "errors.invalidCategory", statusCode: 400 });
    }
    const dataFromDb = await getDataFromDb({
        category,
        data: { tenantId: process.env.SYSTEM_TENANT_ID },
        models: basicModels,
    });
    return dataFromDb || [];
}

async function getSystemData(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const paramsObject = Object.fromEntries(searchParams.entries());
    const { category } = paramsObject;

    const value = await fetchSystemCategory(category);

    return {
        result: {
            message: serverT("success.categoryDataRetrieved", { category }),
            value,
        },
    };
}

export const GET = apiHandler({ GET: getSystemData });
