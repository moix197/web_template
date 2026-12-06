import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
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
    mergeVisibilityConfig,
    VisibilityContext,
    prepareVisibilityContext,
} from "@moix197/helpers/src/visibilitySystem";
import {
    buildDataScopeFilter,
    parseFiltersAndSort,
    sanitizeEqualityFilter,
    scopeFilterToTenant,
} from "@moix197/helpers";
import { getRoleOptionsForIndustry } from "@/data/roles/utils";
import { filterNestedArrays } from "@moix197/helpers/src/arrayFiltering";

// Keys clients legitimately send in the raw `data` param (books page: _id,
// FileExplorer: rootName). Everything else is dropped.
const DATA_PARAM_KEYS = ["_id", "rootName"] as const;

const SKIPPED_CATEGORIES = [
    "tenants",
    /*"users",
    "userTenants",*/
    //"invites",
];

// IMPORTANT: getData uses the actual data category (not "userTenants") as the
// requireUserWithRole `category` parameter — unlike write routes. Read routes
// do not write to userTenants; they read data scoped by tenantId. See CLAUDE.md §3.
async function resolveAuth(req: Request, params: Record<string, string>) {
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

function resolveContext(
    params: Record<string, string>,
    userTenant: any,
    userToken: any,
) {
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

    let { filterQuery, sortObject } = parseFiltersAndSort(filters);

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

interface FetchDataParams {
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

type DataFetcher = (params: FetchDataParams) => Promise<any>;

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
    const { category, filters, activeTenantId, cfgForCat, select,
        filterQuery, visibilityContext, visibilityConfig, sortObject } = params;
    // Platform subscriptions live in the system tenant; a tenant reads its own via parent_id.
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
    });
}

async function fetchCheckoutSessions(params: FetchDataParams) {
    const { category, filters, activeTenantId, cfgForCat, select,
        filterQuery, visibilityContext, visibilityConfig, sortObject } = params;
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
    });
}

async function fetchFileSystem(params: FetchDataParams) {
    const { filters, activeTenantId, data, select, userTenant } = params;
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
    });
}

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
    otherFilters: Record<string, string | number | boolean>;
    activeTenantId: string;
    select: string;
    userTenant: any;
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
                    $or: [
                        { name: parentItemId },
                        { rootName: parentItemId },
                    ],
                },
                activeTenantId,
            ),
            models: basicModels,
            select,
        });
    } catch (error) {
        console.error("FileSystem access check error:", error);
        return [];
    }
}

async function fetchDefault(params: FetchDataParams) {
    const { category, data, activeTenantId, cfgForCat, select,
        filterQuery, visibilityContext, visibilityConfig, sortObject } = params;

    // Server-owned tenantId goes last so client filters can't override it.
    const baseFilter = scopeFilterToTenant(
        { ...sanitizeEqualityFilter(data, DATA_PARAM_KEYS), ...filterQuery },
        activeTenantId,
    );

    // Enforce config-level defaultFilters using $and so clients cannot override them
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

const DATA_FETCHERS: Partial<Record<string, DataFetcher>> = {
    roles: fetchRoles,
    tenants: fetchTenants,
    subscriptions: fetchSubscriptions,
    checkoutSessions: fetchCheckoutSessions,
    fileSystem: fetchFileSystem,
};

// ============================================
// Post-fetch array filtering
// ============================================

async function applyArrayFiltering(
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
// Main handler
// ============================================

async function getDataRoute(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const paramsObject = Object.fromEntries(searchParams.entries());
    const { category, data, activeTenantId, filters, parentItemId, parentCategory } = paramsObject;

    const { userToken, userTenant } = await resolveAuth(req, paramsObject);
    const ctx = resolveContext(paramsObject, userTenant, userToken);

    if (!SKIPPED_CATEGORIES.includes(category) && ctx.readAllowed.size === 0 && category !== "roles") {
        return { result: { message: `No readable fields for ${category}`, value: [], allowed: false } };
    }

    const fetcher = DATA_FETCHERS[category] ?? fetchDefault;
    let dataFromDb = await fetcher({
        category, data, activeTenantId, filters,
        userToken, userTenant,
        cfgForCat: ctx.cfgForCat,
        select: ctx.select,
        filterQuery: ctx.filterQuery,
        sortObject: ctx.sortObject,
        visibilityContext: ctx.visibilityContext,
        visibilityConfig: ctx.visibilityConfig,
    });

    dataFromDb = await applyArrayFiltering(dataFromDb, category, parentItemId, parentCategory, ctx.activeTenantConfigs, activeTenantId);

    return { result: { message: `${category} data retrieved successfully`, value: dataFromDb, allowed: true } };
}

export const GET = apiHandler({ GET: getDataRoute });
