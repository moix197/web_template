// System-tenant category allow-list and reader, extracted from the sibling
// `route.ts` so that route file only exports route handlers (Next App Router
// forbids non-route value exports in `route.ts`). These symbols are shared
// with `/api/getBulkData` so both endpoints read system data with the exact
// same tenant scope and allow-list.
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { requireSystemTenantId } from "@/lib/systemTenant";
import { getDataFromDb } from "@moix197/db/server";
import { toPublicMerchantAccount } from "@moix197/payments/server";
import type { DbDocument } from "@moix197/db/server";

// Categories served from the platform-wide system tenant. Reads are intentionally
// unauthenticated at the category level (global plans/processors are catalogs)
// but are pinned to the system tenant id (requireSystemTenantId) so a tenant-scoped caller
// cannot exfiltrate data from their own tenant via this endpoint.
//
// Every category here is readable by anyone, so each one needs a projection
// that drops secrets (merchant accounts carry decrypted provider credentials).
// Don't add a category without one.
const PUBLIC_SYSTEM_PROJECTIONS = {
    plans: (item: DbDocument) => item,
    merchantAccounts: toPublicMerchantAccount,
} as const;

export const VALID_SYSTEM_CATEGORIES = Object.keys(
    PUBLIC_SYSTEM_PROJECTIONS,
) as readonly (keyof typeof PUBLIC_SYSTEM_PROJECTIONS)[];

export type SystemCategory = (typeof VALID_SYSTEM_CATEGORIES)[number];

export function isValidSystemCategory(
    category: string,
): category is SystemCategory {
    return Object.hasOwn(PUBLIC_SYSTEM_PROJECTIONS, category);
}

// Shared with /api/getBulkData so both endpoints read system data with the
// exact same tenant scope and allow-list — a bulk entry for `system.plans`
// MUST return the same rows `/api/global/data?category=plans` returns.
export async function fetchSystemCategory(
    category: string,
): Promise<DbDocument[]> {
    if (!isValidSystemCategory(category)) {
        throw new UserFacingError({ key: "errors.invalidCategory", statusCode: 400 });
    }
    // Unset/malformed env must not collapse the filter to `{}` (every tenant's rows).
    const tenantId = requireSystemTenantId();
    const dataFromDb = await getDataFromDb<DbDocument>({
        category,
        data: { tenantId },
        models: basicModels,
    });
    return (dataFromDb || []).map(PUBLIC_SYSTEM_PROJECTIONS[category]);
}
