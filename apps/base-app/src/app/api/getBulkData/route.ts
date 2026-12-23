// Idempotency N/A — read endpoint. Safe to retry; no state mutation.
// Rate limit: consider IP-based throttling if publicly exposed.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { fetchCategoryData } from "../getData/fetchers";
import { fetchSystemCategory } from "../global/data/systemCategories";
import type {
    AuthenticatedUserTenant,
    VerifiedSessionUser,
} from "@moix197/auth/src/types";

/** `ctx.userToken` / `ctx.userTenant` as `authMiddleware` sets them. */
type BulkUserToken = VerifiedSessionUser | undefined;
type BulkUserTenant = AuthenticatedUserTenant | null | undefined;

interface CategoryFetchResult {
    value: unknown[];
    allowed: boolean;
    message: string;
}

const MAX_CATEGORIES_PER_REQUEST = 20;

export interface BulkDataRequestItem {
    category: string;
    filters?: string;
    data?: string;
    parentCategory?: string;
    parentItemId?: string;
}

/**
 * The body once `validateRequestShape` passed. It checks the array and the
 * tenant id, NOT the items: one without a string `category` comes back as an
 * entry with an error, a null one fails the whole request.
 */
export interface BulkDataRequestBody {
    requests: BulkDataRequestItem[];
    activeTenantId: string;
}

/** The parsed JSON body before any check. */
type RawBulkDataBody = { [K in keyof BulkDataRequestBody]?: unknown } | null;

export interface BulkDataResultEntry {
    value: unknown[];
    allowed: boolean;
    error?: string;
}

export interface BulkDataResponse {
    results: Record<string, BulkDataResultEntry>;
}

// Pure orchestrator — exported so the route's validation, fan-out, and
// error-normalization behavior can be exercised without entering the ALS
// scope. Auth is the caller's responsibility: pre-migration the route
// inlined `requireUserWithRole`; post-migration the auth runs in
// `authMiddleware` (registered via `routeConfig.auth` below) and projects
// `userToken`/`userTenant` onto `RequestContext` before the handler runs.
//
// Two-layer permission model — neither path enforces a per-category
// `${cat}:read` permission at the top-level auth (`requiredPermissions: []`)
// because the bulk request spans many categories and rejecting the whole
// batch on one missing permission would defeat the purpose:
//   1. Tenant-scoped path (regular categories): `fetchCategoryData` calls
//      `allowedFieldsForAction` per category. If the role has no readable
//      fields, it returns `{ allowed: false, value: [] }` without issuing
//      a DB query. This is the per-category authorization gate.
//   2. System path (`system.*` categories): routed to `fetchSystemCategory`,
//      which serves public catalogs (plans, processors) shared across all
//      tenants. By design no per-category permission applies.
//
// `allowedTenantRoles: ["*"]` (set via `tenantRolesFrom` below) is a
// membership gate, not a role gate. `requireUserWithRole` only runs the
// userTenant lookup when its `tenAllowed.length > 0 || requiredPermissions?.length > 0`
// guard fires. Without it, userTenant is never resolved and
// `enforceTenantMatch` would always throw. The wildcard accepts any
// tenantRole (including none) for that internal check, but
// `enforceTenantMatch` still rejects non-members because
// `checkIfItemExistsOnDb` returns null when the user has no membership in
// `body.activeTenantId`.
export async function runBulkData(
    body: RawBulkDataBody,
    userToken: BulkUserToken,
    userTenant: BulkUserTenant,
): Promise<{ result: BulkDataResponse }> {
    validateRequestShape(body);
    enforceTenantMatch(body, userTenant);
    const results = await fetchAllCategories(body, userToken, userTenant);
    return { result: { results } };
}

export async function getBulkDataRoute(): Promise<{ result: BulkDataResponse }> {
    const ctx = getRequestContext();
    return runBulkData(
        ctx.body as RawBulkDataBody,
        ctx.userToken,
        ctx.userTenant,
    );
}

function validateRequestShape(
    body: RawBulkDataBody,
): asserts body is BulkDataRequestBody {
    if (!body || !Array.isArray(body.requests)) {
        throw new UserFacingError({ key: "errors.bulkRequestsMustBeArray", statusCode: 400 });
    }
    if (body.requests.length === 0) {
        throw new UserFacingError({ key: "errors.bulkRequestsRequired", statusCode: 400 });
    }
    if (body.requests.length > MAX_CATEGORIES_PER_REQUEST) {
        throw new UserFacingError({ key: "errors.bulkRequestsTooMany", args: { max: MAX_CATEGORIES_PER_REQUEST }, statusCode: 400 });
    }
    if (!body.activeTenantId || typeof body.activeTenantId !== "string") {
        throw new UserFacingError({ key: "errors.activeTenantIdRequired", statusCode: 400 });
    }
}

function enforceTenantMatch(
    body: BulkDataRequestBody,
    userTenant: BulkUserTenant,
): void {
    const sessionTenantId =
        userTenant?.tenantId?._id?.toString?.() ??
        userTenant?.tenantId?.toString?.();
    if (!sessionTenantId || sessionTenantId !== body.activeTenantId) {
        throw new UserFacingError({ key: "errors.forbidden", statusCode: 403 });
    }
}

async function fetchAllCategories(
    body: BulkDataRequestBody,
    userToken: BulkUserToken,
    userTenant: BulkUserTenant,
): Promise<Record<string, BulkDataResultEntry>> {
    const settled = await Promise.allSettled(
        body.requests.map((item) =>
            dispatchFetch(item, body.activeTenantId, userToken, userTenant),
        ),
    );

    const results: Record<string, BulkDataResultEntry> = {};
    body.requests.forEach((item, index) => {
        const outcome = settled[index];
        // Unreachable: `allSettled` answers one outcome per request.
        if (!outcome) throw new Error(`No result for request #${index}`);
        results[item.category] = normalizeSettled(outcome);
    });
    return results;
}

// Routes system.* to the global-tenant fetcher (same allow-list, same
// SYSTEM_TENANT_ID scope as GET /api/global/data) so `system.plans` in bulk
// returns identical rows to a single-category `getSystemItems("plans")`.
// Regular entries go through the tenant-scoped Phase-6 orchestrator.
async function dispatchFetch(
    item: BulkDataRequestItem,
    activeTenantId: string,
    userToken: BulkUserToken,
    userTenant: BulkUserTenant,
): Promise<CategoryFetchResult> {
    if (item.category.startsWith("system.")) {
        const systemCategory = item.category.slice(7);
        const value = await fetchSystemCategory(systemCategory);
        return { value, allowed: true, message: "ok" };
    }
    return fetchCategoryData({
        category: item.category,
        data: item.data,
        activeTenantId,
        filters: item.filters ?? "{}",
        parentItemId: item.parentItemId,
        parentCategory: item.parentCategory,
        userToken,
        userTenant,
    });
}

function normalizeSettled(
    settled: PromiseSettledResult<CategoryFetchResult>,
): BulkDataResultEntry {
    if (settled.status === "fulfilled") {
        return {
            value: settled.value.value ?? [],
            allowed: settled.value.allowed,
        };
    }
    return {
        value: [],
        allowed: false,
        error: normalizeError(settled.reason),
    };
}

function normalizeError(reason: unknown): string {
    const raw =
        reason instanceof Error
            ? reason.message
            : typeof reason === "string"
              ? reason
              : "";
    if (isPermissionError(raw)) return "Not authorized";
    return raw || "Unknown error";
}

function isPermissionError(message: string): boolean {
    const m = message.toLowerCase();
    return (
        m.includes("not authorized") ||
        m.includes("forbidden") ||
        m.includes("permission") ||
        m.includes("unauthorized")
    );
}

export const POST = apiHandler(
    { POST: getBulkDataRoute },
    {
        auth: {
            action: "read",
            systemRoles: ["owner", "user", "viewer"],
            // Wildcard membership gate — required to trigger the guard's
            // userTenant lookup without imposing a per-category perm check.
            tenantRolesFrom: () => ["*"],
            requiredPermissions: [],
            tenantIdFrom: (ctx) => {
                const id = readProperty(ctx.body, "activeTenantId");
                return typeof id === "string" ? id : undefined;
            },
        },
    },
);
