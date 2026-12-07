import { basicModels } from "@/data/models/models";
import {
    getDataFromDb,
    checkIfItemExistsOnDb,
    getTenantsForUser,
} from "@moix197/db/server";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { getConfigByCategory } from "@/data/config/configs";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
    VisibilityContext,
    prepareVisibilityContext,
} from "@moix197/helpers/src/visibilitySystem";
import {
    buildDataScopeFilter,
    getDeclaredCategoryFields,
    parseFiltersAndSort,
    resolveUpcomingConfig,
    sanitizeEqualityFilter,
    scopeFilterToTenant,
} from "@moix197/helpers";
import { getRoleOptionsForIndustry } from "@/data/roles/utils";
import { filterNestedArrays } from "@moix197/helpers/src/arrayFiltering";

// Keys clients legitimately send in the raw `data` param (books page: _id,
// FileExplorer: rootName). Everything else is dropped.
const DATA_PARAM_KEYS = ["_id", "rootName"] as const;

export const SKIPPED_CATEGORIES = [
    "tenants",
    /*"users",
    "userTenants",*/
    //"invites",
];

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
    limit: number | undefined;
    skip: number | undefined;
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
    // Filters/sorts on fields the caller can't read are dropped (no value probing).
    const parsed = parseFiltersAndSort(filters, upcomingConfig, {
        readable: readAllowed,
        declared: getDeclaredCategoryFields(cfgForCat),
    });
    const { sortObject, limit, skip } = parsed;
    let filterQuery = parsed.filterQuery;

    // ============================================
    // Layer 5: Data Scope Enforcement
    // ============================================
    // Apply user-scoped filtering for categories that store user-specific data
    // This runs AFTER frontend filters are parsed but BEFORE building the query
    // Owner/admin bypass this restriction automatically. Skipped categories
    // (tenants) use their own fetcher and may be read without a membership.
    if (!SKIPPED_CATEGORIES.includes(category)) {
        filterQuery = buildDataScopeFilter(
            cfgForCat, // Category config (contains scope field)
            userTenant, // Current user context
            userToken, // User auth token
            filterQuery, // Frontend filters (potentially malicious)
        );
    }

    return {
        activeTenantConfigs,
        cfgForCat,
        readAllowed,
        select,
        visibilityContext,
        visibilityConfig,
        filterQuery,
        sortObject,
        limit,
        skip,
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
    limit: number | undefined;
    skip: number | undefined;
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
        limit,
        skip,
    } = params;
    // Platform subscriptions live in the system tenant; a tenant reads its own
    // via parent_id. The owner scope is server-built and applied last so raw
    // client filters can't widen it.
    const ownerScope =
        sanitizeEqualityFilter(filters).parent_id === activeTenantId
            ? { parent_id: activeTenantId }
            : { tenantId: activeTenantId };
    return getDataFromDb({
        category,
        data: { ...filterQuery, ...ownerScope },
        models: basicModels,
        select,
        modelKey: cfgForCat?.data?.model,
        visibilityContext,
        visibilityConfig,
        sort: sortObject,
        limit,
        skip,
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
        limit,
        skip,
    } = params;
    const ownerScope =
        sanitizeEqualityFilter(filters).billToId === activeTenantId
            ? { billToId: activeTenantId }
            : { tenantId: activeTenantId };
    return getDataFromDb({
        category,
        data: { ...filterQuery, ...ownerScope },
        models: basicModels,
        select,
        modelKey: cfgForCat?.data?.model,
        visibilityContext,
        visibilityConfig,
        sort: sortObject,
        limit,
        skip,
    });
}

async function fetchFileSystem(params: FetchDataParams) {
    const { filters, activeTenantId, data, select, userTenant, limit, skip } =
        params;
    const { parentCategory, parentItemId, ...otherFilters } =
        sanitizeEqualityFilter(filters);

    if (parentCategory && parentItemId) {
        return fetchFileSystemWithParent({
            parentCategory: String(parentCategory),
            parentItemId: String(parentItemId),
            otherFilters,
            activeTenantId,
            select,
            userTenant,
            limit,
            skip,
        });
    }

    return getDataFromDb({
        category: "fileSystem",
        data: scopeFilterToTenant(
            {
                ...sanitizeEqualityFilter(data, DATA_PARAM_KEYS),
                ...params.filterQuery,
            },
            activeTenantId,
        ),
        models: basicModels,
        select,
        limit,
        skip,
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
    limit,
    skip,
}: {
    parentCategory: string;
    parentItemId: string;
    otherFilters: Record<string, string | number | boolean>;
    activeTenantId: string;
    select: string;
    userTenant: any;
    limit: number | undefined;
    skip: number | undefined;
}) {
    try {
        // Step 1: Check if parent item exists
        const parentItem = await checkIfItemExistsOnDb({
            category: parentCategory,
            data: { _id: parentItemId, tenantId: activeTenantId },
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
            data: scopeFilterToTenant(
                {
                    ...otherFilters,
                    isDirectory: false,
                    $or: [{ name: parentItemId }, { rootName: parentItemId }],
                },
                activeTenantId,
            ),
            models: basicModels,
            select,
            limit,
            skip,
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
        limit,
        skip,
    } = params;

    // Server-owned tenantId goes last so client filters can't override it.
    const baseFilter = scopeFilterToTenant(
        { ...sanitizeEqualityFilter(data, DATA_PARAM_KEYS), ...filterQuery },
        activeTenantId,
    );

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
        limit,
        skip,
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
    activeTenantId: string,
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
            data: { _id: parentItemId, tenantId: activeTenantId },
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
        limit: ctx.limit,
        skip: ctx.skip,
    });

    dataFromDb = await applyArrayFiltering(
        dataFromDb,
        category,
        parentItemId,
        parentCategory,
        ctx.activeTenantConfigs,
        activeTenantId,
    );

    return {
        value: dataFromDb,
        allowed: true,
        message: `${category} data retrieved successfully`,
    };
}
