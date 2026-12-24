import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import { ForbiddenError } from "@moix197/web_auth/src/server/forbiddenError";
import { expandPermissions, hasAny, OWN_MEMBERSHIP_PERMISSION } from "@moix197/web_auth/src/server/helpers";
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

    if (category === MEMBERS) assertReadsMembers(userTenant);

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

const MEMBERS = "userTenants";

/** All members, or (`fetchCategoryData` then limits the rows) only the caller's own membership. */
function assertReadsMembers(userTenant: AuthenticatedUserTenant | null | undefined): void {
    const industry = userTenant?.tenantId?.industry;
    const permissions = industry ? expandPermissions(industry, userTenant?.role) : new Set<string>();
    if (!hasAny(permissions, [`${MEMBERS}:read`, OWN_MEMBERSHIP_PERMISSION])) {
        throw new ForbiddenError("You don't have the required permissions to perform that action");
    }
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
                // Two rights open the members list: `assertReadsMembers` checks them.
                return needsMembership(cat) && cat !== MEMBERS ? [`${cat}:read`] : [];
            },
            // For the members list this only looks the membership up.
            tenantRolesFrom: (ctx) => (ctx.searchParams.get("category") === MEMBERS ? ["*"] : []),
            // No permission to check means no membership check: pass no tenant.
            tenantIdFrom: (ctx) =>
                needsMembership(ctx.searchParams.get("category"))
                    ? (ctx.searchParams.get("activeTenantId") ?? undefined)
                    : undefined,
        },
    },
);
