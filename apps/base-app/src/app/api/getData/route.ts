import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";
import {
    fetchCategoryData,
    SKIPPED_CATEGORIES,
    type FetchCategoryDataResult,
} from "./fetchers";

async function getDataRoute(): Promise<{ result: FetchCategoryDataResult }> {
    const ctx = getRequestContext();
    const { userToken, userTenant } = ctx;
    const paramsObject = Object.fromEntries(ctx.searchParams.entries());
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

export const GET = apiHandler(
    { GET: getDataRoute },
    {
        auth: {
            action: "read",
            systemRoles: ["owner", "user", "viewer"],
            permissionsFrom: (ctx) => {
                const cat = ctx.searchParams.get("category");
                if (!cat) return [];
                return SKIPPED_CATEGORIES.includes(cat)
                    ? []
                    : [`${cat}:read`];
            },
            tenantIdFrom: (ctx) =>
                ctx.searchParams.get("activeTenantId") ?? undefined,
        },
    },
);
