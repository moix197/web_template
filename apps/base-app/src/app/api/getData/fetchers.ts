import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { redactJobHistoryRecord } from "@moix197/queue/src/jobDataRedaction";
import { basicModels } from "@/data/models/models";
import {
    getDataFromDb,
    checkIfItemExistsOnDb,
    getTenantsForUser,
} from "@moix197/db/server";
import {
    checkUpdatePermission,
    type MembershipCheckItem,
} from "@moix197/web_auth/src/server/membershipCheck";
import { getConfigByCategory } from "@/data/config/configs";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { expandPermissions, isParentScopedGrant, readsOnlyOwnMembership } from "@moix197/web_auth/src/server/helpers";
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import {
    VisibilityConfig,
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
import { redactWriteOnlyFields } from "@moix197/helpers/src/writeOnlyFields";
import { filterNestedArrays } from "@moix197/helpers/src/arrayFiltering";
import type {
    DataRecord,
    MongoFilter,
    RelatedSectionDef,
} from "@moix197/helpers";
import type { DbDocument } from "@moix197/db/server";
import type {
    AuthenticatedUserTenant,
    VerifiedSessionUser,
} from "@moix197/auth/src/types";

// Keys clients legitimately send in the raw `data` param (books page: _id,
// FileExplorer: rootName). Everything else is dropped.
const DATA_PARAM_KEYS = ["_id", "rootName"] as const;

/** Configs of the caller's industry, as `getConfigByCategory` returns them. */
type CategoryConfigs = ReturnType<typeof getConfigByCategory>;
/** One category's config (the app's config type). */
type ReadCategoryConfig = CategoryConfigs[string];
/** `ctx.userTenant`: null on system-only routes and tenant-less reads. */
type ReadUserTenant = AuthenticatedUserTenant | null | undefined;
type ReadUserToken = VerifiedSessionUser | undefined;

/**
 * The auth guards as this module calls them: with the membership's industry,
 * `undefined` for tenant-less reads (registry lookups then miss, so nothing is
 * granted). Method syntax: checked bivariantly against the guards'
 * `industry: string`.
 */
interface ReadGuards {
    allowedFieldsForAction(
        cfgForCat: ReadCategoryConfig | undefined,
        action: "read",
        roles: { tenantRole?: string; systemRole?: string | null },
        opts: {
            categoryName: string;
            industry: string | undefined;
            tenantRoleKey?: string | null;
            parentCategory?: string;
        },
    ): Set<string>;
    isParentScopedGrant(
        industry: string | undefined,
        roleKey: string | null | undefined,
        category: string,
        action: "read",
    ): boolean;
}
const readGuards: ReadGuards = { allowedFieldsForAction, isParentScopedGrant };

export const SKIPPED_CATEGORIES = [
    "tenants",
    /*"users",
    "userTenants",*/
    //"invites",
];

/** What someone who may read only their own membership sees of it. */
const OWN_MEMBERSHIP_FIELDS = ["role", "status", "display", "userId"] as const;

/** The one membership the caller may read, or `null` when their rights on the category are the usual ones. */
function onlyReadableMembership(category: string, userTenant: ReadUserTenant): AuthenticatedUserTenant | null {
    const industry = userTenant?.tenantId?.industry;
    if (category !== "userTenants" || !industry) return null;
    return readsOnlyOwnMembership(expandPermissions(industry, userTenant.role)) ? userTenant : null;
}

// ============================================
// Context resolution (per-category permissions, filters, scope)
// ============================================
// NOTE: exceeds the ~30-line size target by design. The derivations
// (cfgForCat → readAllowed → select, then filterQuery → scope filter) are
// tightly coupled and share bound variables; splitting would just route the
// same inputs through another signature without improving readability.
export interface ResolvedContext {
    activeTenantConfigs: CategoryConfigs;
    cfgForCat: ReadCategoryConfig | undefined;
    readAllowed: Set<string>;
    select: string;
    visibilityContext: VisibilityContext | undefined;
    visibilityConfig: VisibilityConfig | undefined;
    filterQuery: MongoFilter;
    sortObject: Record<string, 1 | -1>;
    limit: number | undefined;
    skip: number | undefined;
}

export function resolveContext(
    params: { category: string; filters: string | undefined; parentCategory?: string },
    userTenant: ReadUserTenant,
    userToken: ReadUserToken,
): ResolvedContext {
    const { category, filters, parentCategory } = params;

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry,
    );
    const cfgForCat: ReadCategoryConfig | undefined =
        activeTenantConfigs[category];

    const ownMembership = onlyReadableMembership(category, userTenant);
    const readAllowed = ownMembership ? new Set<string>(OWN_MEMBERSHIP_FIELDS) : readGuards.allowedFieldsForAction(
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
        category,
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
    // Roles with globalVisibility for the category bypass it. Skipped categories
    // (tenants) use their own fetcher and may be read without a membership.
    if (!SKIPPED_CATEGORIES.includes(category)) {
        filterQuery = buildDataScopeFilter(
            category,
            cfgForCat, // Category config (contains scope field)
            userTenant, // Current user context
            userToken, // User auth token
            filterQuery, // Frontend filters (potentially malicious)
        );
    }

    // Last, so no client filter can replace it.
    if (ownMembership) filterQuery = { ...filterQuery, _id: ownMembership._id };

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
    /** Missing when the client sent none (only possible for `SKIPPED_CATEGORIES`). */
    activeTenantId: string | undefined;
    filters: string | undefined;
    userToken: ReadUserToken;
    userTenant: ReadUserTenant;
    cfgForCat: ReadCategoryConfig | undefined;
    select: string;
    filterQuery: MongoFilter;
    sortObject: Record<string, 1 | -1>;
    visibilityContext: VisibilityContext | undefined;
    visibilityConfig: VisibilityConfig | undefined;
    limit: number | undefined;
    skip: number | undefined;
    /** Verified parent (parent-scoped grants only); wins over any client filter. */
    parentScope?: ParentScope;
}

export interface ParentScope {
    category: string;
    itemId: string;
}

export type DataFetcher = (params: FetchDataParams) => Promise<DataRecord[]>;

// ============================================
// Per-category fetcher functions
// ============================================

// Readable by any member (bulk skips the field check for "roles"): role selects
// (`options: "roles"`, e.g. the invite form of gyms admin, who holds
// invites:create but not roles:read) need the labels. getRoleOptionsForIndustry
// returns only `{ value, name }` of the caller's own (server-side) industry;
// permissions and fieldPermissions never leave the server.
function fetchRoles(params: FetchDataParams) {
    // String(): the registry index coerces a missing industry to "undefined" too.
    return Promise.resolve(
        getRoleOptionsForIndustry(String(params.userTenant?.tenantId?.industry)),
    );
}

async function fetchTenants(params: FetchDataParams) {
    const { userToken } = params;
    if (!userToken) throw missingPropertyError(userToken, "id");
    return getTenantsForUser(userToken.id);
}

/** The TypeError a direct `value.key` read throws on null/undefined. */
function missingPropertyError(value: null | undefined, key: string): TypeError {
    return new TypeError(`Cannot read properties of ${value} (reading '${key}')`);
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
    return getDataFromDb<DbDocument>({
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
    return getDataFromDb<DbDocument>({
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
    // A verified request-level parent beats the legacy filter-level one.
    const parent = params.parentScope ?? {
        category: parentCategory,
        itemId: parentItemId,
    };

    if (parent.category && parent.itemId) {
        return fetchFileSystemWithParent({
            parentCategory: String(parent.category),
            parentItemId: String(parent.itemId),
            otherFilters,
            activeTenantId,
            select,
            userTenant,
            limit,
            skip,
        });
    }

    return getDataFromDb<DbDocument>({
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
    activeTenantId: string | undefined;
    select: string;
    userTenant: ReadUserTenant;
    limit: number | undefined;
    skip: number | undefined;
}): Promise<DbDocument[]> {
    try {
        // Step 1: Check if parent item exists
        const parentItem = await checkIfItemExistsOnDb<MembershipCheckItem>({
            category: parentCategory,
            data: { _id: parentItemId, tenantId: activeTenantId },
            models: basicModels,
            skipNotFound: false,
        });

        // Step 2: Check if user has access to parent item
        if (!userTenant) throw missingPropertyError(userTenant, "_id");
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

        return getDataFromDb<DbDocument>({
            category: "fileSystems",
            data: scopeFilterToTenant(
                {
                    ...otherFilters,
                    // Files directly under the item's folder carry its id as rootName.
                    isDirectory: false,
                    rootName: parentItemId,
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
    const defaultFilters: Readonly<Record<string, unknown>> =
        cfgForCat?.defaultFilters ?? {};
    const hasDefaults = Object.keys(defaultFilters).length > 0;
    const finalFilter = hasDefaults
        ? { $and: [defaultFilters, baseFilter] }
        : baseFilter;

    return getDataFromDb<DbDocument>({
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

// System-owner history rows: re-redact job secrets (rows stored before the
// shared JOB_SECRET_FIELDS list existed may still hold magic links, invite
// URLs, recipients and bodies). Same redaction as /api/admin/queue-history.
async function fetchQueueJobHistory(params: FetchDataParams) {
    const rows = await fetchDefault(params);
    return (rows || []).map(redactJobHistoryRecord);
}

// ============================================
// Strategy map
// ============================================
export const DATA_FETCHERS: Partial<Record<string, DataFetcher>> = {
    queueJobHistory: fetchQueueJobHistory,
    roles: fetchRoles,
    tenants: fetchTenants,
    subscriptions: fetchSubscriptions,
    checkoutSessions: fetchCheckoutSessions,
    fileSystem: fetchFileSystem,
};

export { fetchDefault };

/**
 * True when `category` is read through a custom fetcher (redaction, scoping).
 * Routes that read categories with `getDataFromDb` directly must refuse these,
 * or they bypass that handling (e.g. unredacted `queueJobHistory` rows).
 */
export function hasCustomFetcher(category: string): boolean {
    return Object.prototype.hasOwnProperty.call(DATA_FETCHERS, category);
}

// ============================================
// Post-fetch array filtering
// ============================================
export async function applyArrayFiltering<TItem extends DataRecord>(
    dataFromDb: TItem[],
    category: string,
    parentItemId: string | undefined,
    parentCategory: string | undefined,
    activeTenantConfigs: CategoryConfigs,
    activeTenantId: string | undefined,
): Promise<TItem[]> {
    if (!parentItemId || !parentCategory || !dataFromDb) return dataFromDb;

    try {
        const parentCategoryConfig: ReadCategoryConfig | undefined =
            activeTenantConfigs[parentCategory];
        const related: readonly RelatedSectionDef[] | undefined =
            parentCategoryConfig?.forms?.update?.related;

        if (!related) return dataFromDb;

        const relatedConfig = related.find((rel) => rel.name === category);

        if (!relatedConfig?.arrayFilter) return dataFromDb;

        const parentItem = await getDataFromDb<DbDocument>({
            category: parentCategory,
            data: { _id: parentItemId, tenantId: activeTenantId },
            models: basicModels,
        });

        const parent = parentItem?.[0];
        if (!parent) return dataFromDb;

        return filterNestedArrays(
            dataFromDb,
            relatedConfig.arrayFilter, // ✅ Trusted config, not user input
            parent,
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
    /** Missing when the client sent none (only possible for `SKIPPED_CATEGORIES`). */
    activeTenantId: string | undefined;
    filters: string | undefined;
    parentItemId?: string;
    parentCategory?: string;
    userToken: ReadUserToken;
    userTenant: ReadUserTenant;
}

export interface FetchCategoryDataResult {
    value: DataRecord[];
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

    // Permissions come from the membership, rows from `activeTenantId`: they must be the same workspace.
    if (!SKIPPED_CATEGORIES.includes(category) && !isMembershipOf(userTenant, activeTenantId)) {
        return denied(`No membership in the requested workspace for ${category}`);
    }

    const ctx = resolveContext(
        { category, filters, parentCategory },
        userTenant,
        userToken,
    );

    if (
        !SKIPPED_CATEGORIES.includes(category) &&
        ctx.readAllowed.size === 0 &&
        category !== "roles"
    ) {
        return denied(`No readable fields for ${category}`);
    }

    const parentScope = await resolveParentScope({
        category,
        parentCategory,
        parentItemId,
        activeTenantId,
        userToken,
        userTenant,
    });
    if (parentScope === PARENT_DENIED) {
        return denied(`${category} requires a readable parent item`);
    }
    if (parentScope) {
        // Server-owned child filter goes last so client filters can't widen it.
        ctx.filterQuery = {
            ...ctx.filterQuery,
            ...buildParentChildFilter(parentScope),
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
        parentScope: parentScope ?? undefined,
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
        value: dataFromDb.map((row) => redactWriteOnlyFields(row, ctx.cfgForCat)),
        allowed: true,
        message: `${category} data retrieved successfully`,
    };
}

function isMembershipOf(userTenant: ReadUserTenant, activeTenantId: string | undefined): boolean {
    const tenantId = userTenant?.tenantId;
    return !!tenantId && String(tenantId._id ?? tenantId) === activeTenantId;
}

function denied(message: string): FetchCategoryDataResult {
    return { value: [], allowed: false, message };
}

// ============================================
// Parent-scoped grants (registry `fieldPermissions[cat].read = { tasks: [...] }`)
// ============================================
// Such a grant covers only the children of ONE parent item. The request must
// name a known parent category and an ObjectId parent item the caller can read
// through the normal read path (permissions, data scope, visibility), and the
// child query is then pinned to that parent. Roles without a parent-scoped
// grant are unaffected (null = no parent constraint).
const PARENT_DENIED = Symbol("parentDenied");

type CallerParams = Pick<
    FetchCategoryDataParams,
    "activeTenantId" | "userToken" | "userTenant"
>;

async function resolveParentScope(
    params: CallerParams &
        Pick<FetchCategoryDataParams, "category" | "parentCategory" | "parentItemId">,
): Promise<ParentScope | null | typeof PARENT_DENIED> {
    const { category, parentCategory, parentItemId, userTenant } = params;
    const industry = userTenant?.tenantId?.industry;
    if (!readGuards.isParentScopedGrant(industry, userTenant?.role, category, "read")) {
        return null;
    }
    if (
        !isKnownParentCategory(industry, parentCategory) ||
        !isObjectIdString(parentItemId)
    ) {
        return PARENT_DENIED;
    }
    const readable = await canReadItem({
        ...params,
        category: parentCategory,
        itemId: parentItemId,
    });
    return readable ? { category: parentCategory, itemId: parentItemId } : PARENT_DENIED;
}

// Own config key of the tenant's industry, read through the default fetcher.
function isKnownParentCategory(
    industry: string | undefined,
    parentCategory: unknown,
): parentCategory is string {
    return (
        typeof parentCategory === "string" &&
        Object.hasOwn(getConfigByCategory(industry), parentCategory) &&
        !SKIPPED_CATEGORIES.includes(parentCategory) &&
        !Object.hasOwn(DATA_FETCHERS, parentCategory)
    );
}

// Same gates as GET /api/getData for one item: no readable fields, or filtered
// out by data scope / visibility (e.g. another member's user-scoped item), or
// absent from this tenant all read as "not readable".
async function canReadItem(
    params: CallerParams & { category: string; itemId: string },
): Promise<boolean> {
    const { category, itemId, activeTenantId, userToken, userTenant } = params;
    const ctx = resolveContext({ category, filters: "{}" }, userTenant, userToken);
    if (ctx.readAllowed.size === 0) return false;
    const rows = await fetchDefault({
        category,
        data: JSON.stringify({ _id: itemId }),
        activeTenantId,
        filters: "{}",
        userToken,
        userTenant,
        cfgForCat: ctx.cfgForCat,
        select: "_id",
        filterQuery: ctx.filterQuery,
        sortObject: {},
        visibilityContext: ctx.visibilityContext,
        visibilityConfig: ctx.visibilityConfig,
        limit: 1,
        skip: undefined,
    });
    // A read pinned to the caller's own membership answers with that one, whichever was asked for
    return Array.isArray(rows) && rows.some((row) => String(readProperty(row, "_id")) === itemId.toLowerCase());
}

// Children link to their parent through the `scope` / `scopeId` convention
// (comments, memberships, interests). fileSystem uses its own folder link,
// applied by fetchFileSystem from `parentScope`.
function buildParentChildFilter(parent: ParentScope): Record<string, string> {
    return { scope: parent.category, scopeId: parent.itemId };
}
