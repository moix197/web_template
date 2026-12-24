import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { checkIfItemExistsOnDb, getDataFromDb } from "@moix197/db/server";
import { getConfigByCategory } from "@/data/config/configs";
import { hasCustomFetcher } from "@/app/api/getData/fetchers";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { redactWriteOnlyFields } from "@moix197/helpers/src/writeOnlyFields";
import { getUserMemberships } from "@moix197/helpers/src/membershipOperations";
import {
    mergeVisibilityConfig,
    VisibilityConfig,
    VisibilityContext,
} from "@moix197/helpers/src/visibilitySystem";
import {
    buildDataScopeFilter,
    getDeclaredCategoryFields,
    parseFiltersAndSort,
    resolveUpcomingConfig,
    roleHasGlobalVisibilityForCategory,
    scopeFilterToTenant,
} from "@moix197/helpers";
import type { DataRecord, IdLike } from "@moix197/helpers";
import type { DbDocument } from "@moix197/db/server";
import type {
    AuthenticatedUserTenant,
    UserTenantRecord,
    VerifiedSessionUser,
} from "@moix197/auth/src/types";

interface AssignedItemsResponse {
    result: { message: string; value: DataRecord[]; allowed?: boolean };
}

function resolveContext(
    params: { category: string; filtersParam: string | null },
    userTenant: AuthenticatedUserTenant,
    userToken: VerifiedSessionUser | undefined,
) {
    const { category, filtersParam } = params;

    const activeTenantConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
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
        }
    );

    const select = [...readAllowed, "_id"].join(" ");

    let visibilityContext: VisibilityContext | undefined;
    let visibilityConfig: VisibilityConfig | undefined = undefined;

    if (cfgForCat?.visibility && userTenant?.tenantId) {
        visibilityConfig = mergeVisibilityConfig(cfgForCat.visibility);

        const industry = userTenant?.tenantId?.industry || "system";
        const isTenantOwner = roleHasGlobalVisibilityForCategory(
            userTenant?.role,
            industry,
            category,
            userToken?.role
        );

        visibilityContext = {
            userId: userTenant._id,
            userRole: userTenant?.role || userToken?.role || "user",
            tenantId: userTenant.tenantId._id || userTenant.tenantId,
            isTenantOwner,
            industry,
        };
    }

    // Filters/sorts on fields the caller can't read are dropped (no value probing).
    // `memberId` is undeclared, so it stays available as an exact-match token.
    const { filterQuery, sortObject, limit, skip } = parseFiltersAndSort(
        filtersParam,
        resolveUpcomingConfig(cfgForCat, category),
        { readable: readAllowed, declared: getDeclaredCategoryFields(cfgForCat) },
    );

    // Extract memberId from filters — handled separately as membership scope; must not
    // interfere with the DB data filter passed to getDataFromDb
    const memberId =
        typeof filterQuery.memberId === "string" ? filterQuery.memberId : undefined;
    delete filterQuery.memberId;

    return {
        activeTenantConfigs,
        cfgForCat,
        readAllowed,
        select,
        visibilityContext,
        visibilityConfig,
        filterQuery,
        memberId,
        sortObject,
        limit,
        skip,
    };
}

async function getAssignedItemsRoute(): Promise<AssignedItemsResponse> {
    const ctx = getRequestContext();
    const { userToken } = ctx;
    const category = ctx.searchParams.get("category");
    const activeTenantId = ctx.searchParams.get("activeTenantId");
    const filtersParam = ctx.searchParams.get("filters");

    if (!category || !activeTenantId) {
        throw new UserFacingError({ key: "errors.missingRequiredParams", statusCode: 400 });
    }
    // This route reads with getDataFromDb directly; categories with a custom
    // getData fetcher (redaction, scoping) are only readable through /api/getData.
    if (hasCustomFetcher(category)) {
        throw new UserFacingError({ key: "errors.invalidCategory", statusCode: 400 });
    }
    // `category` is set, so auth required `<category>:read`: membership resolved.
    const userTenant = requireRouteUserTenant(ctx);

    const {
        cfgForCat,
        readAllowed,
        select,
        visibilityContext,
        visibilityConfig,
        filterQuery,
        memberId,
        sortObject,
        limit,
        skip,
    } = resolveContext({ category, filtersParam }, userTenant, userToken);

    if (readAllowed.size === 0) {
        return {
            result: {
                message: `No readable fields for ${category}`,
                value: [],
                allowed: false,
            },
        };
    }

    // Determine target user for membership query
    let targetUserId: IdLike = userTenant._id;

    if (memberId && memberId !== userTenant._id.toString()) {
        const targetMember = await checkIfItemExistsOnDb<
            Pick<UserTenantRecord, "_id">
        >({
            category: "userTenants",
            data: {
                _id: memberId,
                tenantId: activeTenantId,
            },
            models: basicModels,
            skipNotFound: true,
        });

        if (!targetMember) {
            throw new UserFacingError({ key: "errors.memberNotFound", statusCode: 404 });
        }

        targetUserId = targetMember._id;
    }

    const memberships = await getUserMemberships(
        {
            userTenantId: targetUserId,
            scope: category,
            tenantId: activeTenantId,
        },
        basicModels
    );

    const scopeIds = memberships.map((m) => m.scopeId);

    if (scopeIds.length === 0) {
        return {
            result: {
                message: `No assigned ${category} found`,
                value: [],
            },
        };
    }

    // Apply data-scope enforcement after combining membership filter with user filters.
    // Membership scope goes last so a client `_id` filter can't widen it.
    const queryFilter = buildDataScopeFilter(
        category,
        cfgForCat,
        userTenant,
        userToken,
        {
            ...filterQuery,
            _id: { $in: scopeIds },
        }
    );

    const modelKey = cfgForCat?.data?.model;
    const dataFromDb = await getDataFromDb<DbDocument>({
        category,
        data: scopeFilterToTenant(queryFilter, activeTenantId),
        models: basicModels,
        select,
        modelKey,
        visibilityContext,
        visibilityConfig,
        sort: sortObject,
        limit,
        skip,
    });

    return {
        result: {
            message: serverT("success.assignedItemsRetrieved", { category }),
            value: dataFromDb.map((row) => redactWriteOnlyFields(row, cfgForCat)),
            allowed: true,
        },
    };
}

export const GET = apiHandler(
    { GET: getAssignedItemsRoute },
    {
        auth: {
            action: "read",
            systemRoles: ["owner", "user", "viewer"],
            permissionsFrom: "query.category",
            tenantIdFrom: (ctx) =>
                ctx.searchParams.get("activeTenantId") ?? undefined,
        },
    },
);
