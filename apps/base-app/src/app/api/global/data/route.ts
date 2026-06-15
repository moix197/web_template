// Auth not migrated to middleware — this route is intentionally
// unauthenticated. It serves a fixed allow-list of public catalog
// categories (plans, paymentMethods, merchantAccounts) pinned to
// `process.env.SYSTEM_TENANT_ID`. Pre-migration there was no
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
