import { basicModels } from "@/data/models/models";
import {
    getDataFromDb,
    checkIfItemExistsOnDb,
    getTenantsForUser,
} from "@moix197/db/server";
import { requireUserWithRole } from "@moix197/web_auth";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { getConfigByCategory } from "@/data/config/configs";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
    VisibilityContext,
    prepareVisibilityContext,
} from "@moix197/helpers/src/visibilitySystem";
import {
    buildDataScopeFilter,
    parseFiltersAndSort,
    type UpcomingConfig,
} from "@moix197/helpers";
import { getRoleOptionsForIndustry } from "@/data/roles/utils";
import { filterNestedArrays } from "@moix197/helpers/src/arrayFiltering";

export const SKIPPED_CATEGORIES = [
    "tenants",
    /*"users",
    "userTenants",*/
    //"invites",
];

// ============================================
// Auth
// ============================================
// IMPORTANT: getData uses the actual data category (not "userTenants") as the
// requireUserWithRole `category` parameter — unlike write routes. Read routes
// do not write to userTenants; they read data scoped by tenantId. See CLAUDE.md §3.
export async function resolveAuth(
    req: Request,
    params: Record<string, string>,
) {
    const { category, activeTenantId } = params;
    return requireUserWithRole({
        req,
        action: "read",
        allowedSystemRoles: ["owner", "user", "viewer"],
        requiredPermissions: SKIPPED_CATEGORIES.includes(category)
            ? []
            : [`${category}:read`],
        category: category,
        data: { tenantId: activeTenantId },
        populate: {
            path: "tenantId",
        },
    });
}

// ============================================
// Context resolution (per-category permissions, filters, scope)
// ============================================
// NOTE: exceeds the ~30-line size target by design. The derivations
// (cfgForCat → readAllowed → select, then filterQuery → scope filter) are
// tightly coupled and share bound variables; splitting would just route the
// same inputs through another signature without improving readability.
export interface ResolvedContext {
    activeTenantConfigs: any;
    cfgForCat: any;
    readAllowed: Set<string> | any;
    select: string;
    visibilityContext: VisibilityContext | undefined;
    visibilityConfig: any;
    filterQuery: Record<string, any>;
    sortObject: Record<string, any>;
}

// Reads `cfgForCat.filters?.upcoming` and validates it before forwarding to
// `parseFiltersAndSort`. A malformed opt-in (missing or non-string `dateField`)
// is downgraded to `undefined` with a warning so we never inject a Mongo query
// keyed on `undefined` — `buildDateWindowFilter` would also throw, but guarding
// here keeps the loud failure on the server side without producing a 500.
function resolveUpcomingConfig(
    cfgForCat: any,
    category: string,
): UpcomingConfig | undefined {
    const raw = cfgForCat?.filters?.upcoming;
    if (!raw) return undefined;
    if (typeof raw.dateField !== "string" || raw.dateField.length === 0) {
        console.warn(
            `[getData] Category "${category}" has filters.upcoming but no valid dateField — ignoring.`,
        );
        return undefined;
    }
    return raw as UpcomingConfig;
}

export function resolveContext(
    params: Record<string, string>,
    userTenant: any,
    userToken: any,
): ResolvedContext {
    const { category, filters, parentCategory } = params;

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry,
    );
    const cfgForCat = activeTenantConfigs[category];

    const readAllowed = allowedFieldsForAction(
        cfgForCat,
        "read",
        {
            tenantRole: userTenant?.role,
            systemRole: userToken?.role,
        },
        {
            categoryName: category,
            industry: userTenant?.tenantId?.industry,
            tenantRoleKey: userTenant?.role,
            parentCategory, // ← For scope-based permissions
        },
    );

    const select = [...readAllowed, "_id"].join(" ");

    const { visibilityContext, visibilityConfig } = prepareVisibilityContext(
        cfgForCat,
        userTenant,
        userToken,
    );

    const upcomingConfig = resolveUpcomingConfig(cfgForCat, category);
    let { filterQuery, sortObject } = parseFiltersAndSort(
        filters,
        upcomingConfig,
    );

    // ============================================
    // Layer 5: Data Scope Enforcement
    // ============================================
    // Apply user-scoped filtering for categories that store user-specific data
    // This runs AFTER frontend filters are parsed but BEFORE building the query
    // Owner/admin bypass this restriction automatically
    filterQuery = buildDataScopeFilter(
        cfgForCat, // Category config (contains scope field)
        userTenant, // Current user context
        userToken, // User auth token
        filterQuery, // Frontend filters (potentially malicious)
    );

    return {
        activeTenantConfigs,
        cfgForCat,
        readAllowed,
        select,
        visibilityContext,
        visibilityConfig,
        filterQuery,
        sortObject,
    };
}

// ============================================
// Fetch param types
// ============================================
export interface FetchDataParams {
    category: string;
    data: string | undefined;
    activeTenantId: string;
    filters: string;
    userToken: any;
    userTenant: any;
    cfgForCat: any;
    select: string;
    filterQuery: Record<string, any>;
    sortObject: Record<string, any>;
    visibilityContext: VisibilityContext | undefined;
    visibilityConfig: any;
}

export type DataFetcher = (params: FetchDataParams) => Promise<any>;

// ============================================
// Per-category fetcher functions
// ============================================

function fetchRoles(params: FetchDataParams) {
    return Promise.resolve(
        getRoleOptionsForIndustry(params.userTenant?.tenantId?.industry),
    );
}

async function fetchTenants(params: FetchDataParams) {
    return getTenantsForUser(params.userToken.id);
}

async function fetchSubscriptions(params: FetchDataParams) {
    const {
        category,
        filters,
        activeTenantId,
        cfgForCat,
        select,
        filterQuery,
        visibilityContext,
        visibilityConfig,
        sortObject,
    } = params;
    const finalData = JSON.parse(filters);
    const userOrOwner =
        finalData?.parent_id == activeTenantId
            ? { ...finalData }
            : { tenantId: activeTenantId };
    return getDataFromDb({
        category,
        data: { ...userOrOwner, ...filterQuery },
        models: basicModels,
        select,
        modelKey: cfgForCat?.data?.model,
        visibilityContext,
        visibilityConfig,
        sort: sortObject,
    });
}

async function fetchCheckoutSessions(params: FetchDataParams) {
    const {
        category,
        filters,
        activeTenantId,
        cfgForCat,
        select,
        filterQuery,
        visibilityContext,
        visibilityConfig,
        sortObject,
    } = params;
    const finalData = JSON.parse(filters);
    const userOrOwner =
        finalData?.billToId == activeTenantId
            ? { ...finalData }
            : { tenantId: activeTenantId };
    return getDataFromDb({
        category,
        data: { ...userOrOwner, ...filterQuery },
        models: basicModels,
        select,
        modelKey: cfgForCat?.data?.model,
        visibilityContext,
        visibilityConfig,
        sort: sortObject,
    });
}

async function fetchFileSystem(params: FetchDataParams) {
    const { filters, activeTenantId, data, select, userTenant } = params;
    const finalData = filters ? JSON.parse(filters) : {};
    const { parentCategory, parentItemId, ...otherFilters } = finalData;

    if (parentCategory && parentItemId) {
        return fetchFileSystemWithParent({
            parentCategory,
            parentItemId,
            otherFilters,
            activeTenantId,
            select,
            userTenant,
        });
    }

    return getDataFromDb({
        category: "fileSystem",
        data: {
            tenantId: activeTenantId,
            ...(typeof data === "string" ? JSON.parse(data) : data),
            ...params.filterQuery,
        },
        models: basicModels,
        select,
    });
}

// NOTE: exceeds the ~30-line size target by design. The two-step
// exists/permission check paired with structured error fallback is a cohesive
// unit; splitting it would spread the fallback `return []` across multiple
// functions and obscure the fail-safe contract.
async function fetchFileSystemWithParent({
    parentCategory,
    parentItemId,
    otherFilters,
    activeTenantId,
    select,
    userTenant,
}: {
    parentCategory: string;
    parentItemId: string;
    otherFilters: Record<string, any>;
    activeTenantId: string;
    select: string;
    userTenant: any;
}) {
    try {
        // Step 1: Check if parent item exists
        const parentItem = await checkIfItemExistsOnDb({
            category: parentCategory,
            data: { _id: parentItemId },
            models: basicModels,
            skipNotFound: false,
        });

        // Step 2: Check if user has access to parent item
        const hasAccess = await checkUpdatePermission({
            userId: userTenant._id.toString(),
            category: parentCategory,
            itemId: parentItemId,
            tenantId: userTenant.tenantId._id
                ? userTenant.tenantId._id.toString()
                : userTenant.tenantId.toString(),
            models: basicModels,
            item: parentItem,
            userRole: userTenant.role,
            industry: userTenant.tenantId.industry,
        });

        if (!hasAccess) {
            return [];
        }

        return getDataFromDb({
            category: "fileSystems",
            data: {
                tenantId: activeTenantId,
                isDirectory: false,
                $or: [{ name: parentItemId }, { rootName: parentItemId }],
                ...otherFilters,
            },
            models: basicModels,
            select,
        });
    } catch (error) {
        console.error("FileSystem access check error:", error);
        return [];
    }
}

async function fetchDefault(params: FetchDataParams) {
    const {
        category,
        data,
        activeTenantId,
        cfgForCat,
        select,
        filterQuery,
        visibilityContext,
        visibilityConfig,
        sortObject,
    } = params;

    const baseFilter = {
        tenantId: activeTenantId,
        ...(typeof data === "string" ? JSON.parse(data) : data),
        ...filterQuery,
    };

    // Enforce config-level defaultFilters using $and so clients cannot override them.
    // The `_dateFilter` token (handled inside parseFiltersAndSort) also merges via
    // $and on `filterQuery`, so a config-level `defaultFilters` clause and a client-
    // sent `_dateFilter` clause on the same field are additive (intersected), not
    // conflicting — the more restrictive view wins, which is the intended posture.
    const defaultFilters = cfgForCat?.defaultFilters ?? {};
    const hasDefaults = Object.keys(defaultFilters).length > 0;
    const finalFilter = hasDefaults
        ? { $and: [defaultFilters, baseFilter] }
        : baseFilter;

    return getDataFromDb({
        category,
        data: finalFilter,
        models: basicModels,
        select,
        modelKey: cfgForCat?.data?.model,
        visibilityContext,
        visibilityConfig,
        categoryConfig: cfgForCat,
        sort: sortObject,
    });
}

// ============================================
// Strategy map
// ============================================
export const DATA_FETCHERS: Partial<Record<string, DataFetcher>> = {
    roles: fetchRoles,
    tenants: fetchTenants,
    subscriptions: fetchSubscriptions,
    checkoutSessions: fetchCheckoutSessions,
    fileSystem: fetchFileSystem,
};

export { fetchDefault };

// ============================================
// Post-fetch array filtering
// ============================================
export async function applyArrayFiltering(
    dataFromDb: any,
    category: string,
    parentItemId: string | undefined,
    parentCategory: string | undefined,
    activeTenantConfigs: any,
): Promise<any> {
    if (!parentItemId || !parentCategory || !dataFromDb) return dataFromDb;

    try {
        const parentCategoryConfig = activeTenantConfigs[parentCategory];

        if (!parentCategoryConfig?.forms?.update?.related) return dataFromDb;

        const relatedConfig = parentCategoryConfig.forms.update.related.find(
            (rel: any) => rel.name === category,
        );

        if (!relatedConfig?.arrayFilter) return dataFromDb;

        const parentItem = await getDataFromDb({
            category: parentCategory,
            data: { _id: parentItemId },
            models: basicModels,
        });

        if (!parentItem || parentItem.length === 0) return dataFromDb;

        return filterNestedArrays(
            dataFromDb,
            relatedConfig.arrayFilter, // ✅ Trusted config, not user input
            parentItem[0],
            basicModels,
        );
    } catch (error) {
        console.error("[getData] Array filtering failed:", error);
        // Continue without filtering on error (fail-safe)
        return dataFromDb;
    }
}

// ============================================
// Orchestrator — single (category, filters) fetch given already-resolved auth
// ============================================
// Used by /api/getData and /api/getBulkData (Phase 7) so both endpoints share
// one code path for context resolution, permission gating, fetcher dispatch,
// and array filtering. Auth MUST be resolved by the caller (once for bulk) so
// requireUserWithRole is not invoked per category.
//
// NOTE: exceeds the ~30-line size target by design. Most of the body is
// parameter plumbing for the wide `FetchDataParams` shape; splitting the
// spread into a helper would just rename the forwarding without reducing
// surface area.
export interface FetchCategoryDataParams {
    category: string;
    data?: string;
    activeTenantId: string;
    filters: string;
    parentItemId?: string;
    parentCategory?: string;
    userToken: any;
    userTenant: any;
}

export interface FetchCategoryDataResult {
    value: any;
    allowed: boolean;
    message: string;
}

export async function fetchCategoryData(
    params: FetchCategoryDataParams,
): Promise<FetchCategoryDataResult> {
    const {
        category,
        data,
        activeTenantId,
        filters,
        parentItemId,
        parentCategory,
        userToken,
        userTenant,
    } = params;

    const ctx = resolveContext(
        { category, filters, parentCategory: parentCategory as string },
        userTenant,
        userToken,
    );

    if (
        !SKIPPED_CATEGORIES.includes(category) &&
        ctx.readAllowed.size === 0 &&
        category !== "roles"
    ) {
        return {
            value: [],
            allowed: false,
            message: `No readable fields for ${category}`,
        };
    }

    const fetcher = DATA_FETCHERS[category] ?? fetchDefault;
    let dataFromDb = await fetcher({
        category,
        data,
        activeTenantId,
        filters,
        userToken,
        userTenant,
        cfgForCat: ctx.cfgForCat,
        select: ctx.select,
        filterQuery: ctx.filterQuery,
        sortObject: ctx.sortObject,
        visibilityContext: ctx.visibilityContext,
        visibilityConfig: ctx.visibilityConfig,
    });

    dataFromDb = await applyArrayFiltering(
        dataFromDb,
        category,
        parentItemId,
        parentCategory,
        ctx.activeTenantConfigs,
    );

    return {
        value: dataFromDb,
        allowed: true,
        message: `${category} data retrieved successfully`,
    };
}
