// Auth not migrated to middleware — this route is intentionally
// unauthenticated. It serves a fixed allow-list of public catalog
// categories (plans, merchantAccounts — secrets projected out) pinned to
// the system tenant id (requireSystemTenantId). Pre-migration there was no
// `requireUserWithRole` call to remove; adding `routeConfig.auth` would
// change observable behavior (anonymous reads → auth required), which
// is out of scope for Phase 7. See plans/API_MIDDLEWARE_FRAMEWORK.md
// Phase 7 entry for the full rationale.
//
// The system-tenant allow-list and reader live in the sibling
// `./systemCategories` module: Next App Router `route.ts` files may only
// export route handlers (GET/POST/etc.) and a few allowed config exports,
// so non-route values cannot live here.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { fetchSystemCategory } from "./systemCategories";
import type { DbDocument } from "@moix197/db/server";

async function getSystemData(
    req: Request,
): Promise<{ result: { message: string; value: DbDocument[] } }> {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get("category") ?? "";

    const value = await fetchSystemCategory(category);

    return {
        result: {
            message: serverT("success.categoryDataRetrieved", { category }),
            value,
        },
    };
}

export const GET = apiHandler({ GET: getSystemData });
