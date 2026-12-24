/**
 * Items of the caller's workspace for the product's own API routes, through the
 * same checks as `/api/getData` and `/api/update`: role, field limits, data
 * scope, visibility and the read-only freeze. A category the caller's role has
 * no right to answers 403. Call them inside a `customApiHandler` route with
 * `auth`; the workspace is always the one that check resolved, never a parameter.
 */
import { ForbiddenError } from "@moix197/web_auth/src/server/forbiddenError";
import { expandPermissions, hasAnyPerm } from "@moix197/web_auth/src/server/helpers";
import { getRequestContext } from "@moix197/next-server";
import type { DataRecord } from "@moix197/helpers";
import { fetchCategoryData, SKIPPED_CATEGORIES } from "@/app/api/getData/fetchers";
import { updateItemForCaller } from "@/app/api/update/updateItem";
import { getConfigByCategory } from "@/data/config/configs";
import { requireRouteTenantId, requireRouteUserTenant } from "@/lib/routeContext";

/** The request's verified membership; throws 403 unless the category is one of its industry's. */
function resolveCaller(category: string) {
    const ctx = getRequestContext();
    const userTenant = requireRouteUserTenant(ctx);
    const known = Object.hasOwn(getConfigByCategory(userTenant.tenantId.industry), category);
    if (!known || SKIPPED_CATEGORIES.includes(category)) throw refused(category);
    return { userTenant, userToken: ctx.userToken, tenantId: requireRouteTenantId(ctx) };
}

function refused(category: string): ForbiddenError {
    return new ForbiddenError(`You don't have the required permissions for ${category}`);
}

/** The items the caller may see, with only the fields they may read. `filters` as in `/api/getData`. */
export async function readWorkspaceItems(category: string, filters: Readonly<Record<string, unknown>> = {}): Promise<DataRecord[]> {
    const { tenantId, ...caller } = resolveCaller(category);
    const result = await fetchCategoryData({ ...caller, category, activeTenantId: tenantId, filters: JSON.stringify(filters) });
    if (!result.allowed) throw refused(category);
    return result.value;
}

/** Never throws: the change is saved, so an error here would only invite a second try. */
async function readBack(category: string, id: string): Promise<DataRecord> {
    try {
        const items = await readWorkspaceItems(category, { _id: id });
        return items.find((item) => String(item._id) === id.toLowerCase()) ?? { _id: id };
    } catch (error) {
        if (!(error instanceof ForbiddenError)) console.error(`[workspaceItems] ${category} updated, but not read back:`, error);
        return { _id: id };
    }
}

/**
 * Updates one item as the caller: validation, hooks and events run, and fields they may not change are left out.
 * Returns the item as `readWorkspaceItems` gives it; only its `_id` when the caller may not read it (any more).
 */
export async function updateWorkspaceItem(category: string, id: string, data: Record<string, unknown>): Promise<DataRecord> {
    const { userTenant, userToken, tenantId } = resolveCaller(category);
    const permissions = expandPermissions(userTenant.tenantId.industry, userTenant.role);
    if (!hasAnyPerm(permissions, [`${category}:update`])) throw refused(category);
    await updateItemForCaller({ category, id, data, activeTenant: { _id: tenantId } }, userToken, userTenant);
    return readBack(category, id);
}
