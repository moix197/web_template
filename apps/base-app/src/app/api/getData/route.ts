import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";
import {
    fetchCategoryData,
    SKIPPED_CATEGORIES,
    type FetchCategoryDataResult,
} from "./fetchers";

/**
 * First value of each parameter, the one the auth config below checks.
 * `Object.fromEntries(searchParams)` keeps the last, so a repeated
 * `activeTenantId` would read a workspace nobody authorized.
 */
function readFirstValues(searchParams: URLSearchParams): Partial<Record<string, string>> {
    return Object.fromEntries(
        [...searchParams.keys()].map((name) => [name, searchParams.get(name) ?? ""]),
    );
}

async function getDataRoute(): Promise<{ result: FetchCategoryDataResult }> {
    const ctx = getRequestContext();
    const { userToken, userTenant } = ctx;
    const paramsObject = readFirstValues(ctx.searchParams);
    const {
        category,
        data,
        activeTenantId,
        filters,
        parentItemId,
        parentCategory,
    } = paramsObject;

    if (!category) {
        return {
            result: {
                message: "Category is required",
                value: [],
                allowed: false,
            },
        };
    }

    const { value, allowed, message } = await fetchCategoryData({
        category,
        data,
        activeTenantId,
        filters,
        parentItemId,
        parentCategory,
        userToken,
        userTenant,
    });

    return { result: { message, value, allowed } };
}

/** Skipped categories (tenants) and a missing category are answered without a workspace. */
function needsMembership(category: string | null): boolean {
    return !!category && !SKIPPED_CATEGORIES.includes(category);
}

export const GET = apiHandler(
    { GET: getDataRoute },
    {
        auth: {
            action: "read",
            systemRoles: ["owner", "user", "viewer"],
            permissionsFrom: (ctx) => {
                const cat = ctx.searchParams.get("category");
                return needsMembership(cat) ? [`${cat}:read`] : [];
            },
            // No permission to check means no membership check: pass no tenant.
            tenantIdFrom: (ctx) =>
                needsMembership(ctx.searchParams.get("category"))
                    ? (ctx.searchParams.get("activeTenantId") ?? undefined)
                    : undefined,
        },
    },
);
