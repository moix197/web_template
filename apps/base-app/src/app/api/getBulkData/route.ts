// Idempotency N/A — read endpoint. Safe to retry; no state mutation.
// Rate limit: consider IP-based throttling if publicly exposed.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireUserWithRole } from "@moix197/web_auth";
import { fetchCategoryData } from "../getData/fetchers";
import { fetchSystemCategory } from "../global/data/route";

const MAX_CATEGORIES_PER_REQUEST = 20;

export interface BulkDataRequestItem {
    category: string;
    filters?: string;
    data?: string;
    parentCategory?: string;
    parentItemId?: string;
}

export interface BulkDataRequestBody {
    requests: BulkDataRequestItem[];
    activeTenantId: string;
}

export interface BulkDataResultEntry {
    value: unknown[];
    allowed: boolean;
    error?: string;
}

export interface BulkDataResponse {
    results: Record<string, BulkDataResultEntry>;
}

export async function getBulkDataRoute(req: Request): Promise<any> {
    const body = (await req.json()) as BulkDataRequestBody;

    validateRequestShape(body);

    // Single auth call establishes session authority for all fetches. The
    // session-resolved userTenant.tenantId is the authoritative tenantId —
    // body.activeTenantId is only accepted after it matches this value.
    //
    // Two-layer permission model — neither path enforces a per-category
    // `${cat}:read` permission at this top-level call (requiredPermissions: [])
    // because the bulk request spans many categories and rejecting the whole
    // batch on one missing permission would defeat the purpose:
    //   1. Tenant-scoped path (regular categories): `fetchCategoryData` calls
    //      `allowedFieldsForAction` per category. If the role has no readable
    //      fields, it returns `{ allowed: false, value: [] }` without issuing
    //      a DB query. This is the per-category authorization gate.
    //   2. System path (`system.*` categories): routed to `fetchSystemCategory`
    //      below, which serves public catalogs (plans, processors) shared
    //      across all tenants. By design no per-category permission applies.
    //
    // `allowedTenantRoles: ["*"]` is a membership gate, not a role gate.
    // `requireUserWithRole` only runs the userTenant lookup when tenAllowed
    // or requiredPermissions is non-empty (guard.ts:74). Without it, userTenant
    // is never resolved and `enforceTenantMatch` below would always throw. The
    // wildcard accepts any tenantRole (including none) for the purposes of
    // that internal check, but `enforceTenantMatch` still rejects non-members
    // because `checkIfItemExistsOnDb` returns null when the user has no
    // membership in `body.activeTenantId`.
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        action: "read",
        allowedSystemRoles: ["owner", "user", "viewer"],
        allowedTenantRoles: ["*"],
        requiredPermissions: [],
        category: "userTenants",
        data: { tenantId: body.activeTenantId },
        populate: { path: "tenantId" },
    });

    enforceTenantMatch(body, userTenant);

    const results = await fetchAllCategories(body, userToken, userTenant);
    return { result: { results } };
}

function validateRequestShape(body: BulkDataRequestBody): void {
    if (!body || !Array.isArray(body.requests)) {
        throw new Error("requests must be an array");
    }
    if (body.requests.length === 0) {
        throw new Error("requests must be non-empty");
    }
    if (body.requests.length > MAX_CATEGORIES_PER_REQUEST) {
        throw new Error(
            `requests exceeds maximum of ${MAX_CATEGORIES_PER_REQUEST} categories`,
        );
    }
    if (!body.activeTenantId || typeof body.activeTenantId !== "string") {
        throw new Error("activeTenantId is required");
    }
}

function enforceTenantMatch(body: BulkDataRequestBody, userTenant: any): void {
    const sessionTenantId =
        userTenant?.tenantId?._id?.toString?.() ??
        userTenant?.tenantId?.toString?.();
    if (!sessionTenantId || sessionTenantId !== body.activeTenantId) {
        throw new Error("Forbidden");
    }
}

async function fetchAllCategories(
    body: BulkDataRequestBody,
    userToken: any,
    userTenant: any,
): Promise<Record<string, BulkDataResultEntry>> {
    const settled = await Promise.allSettled(
        body.requests.map((item) =>
            dispatchFetch(item, body.activeTenantId, userToken, userTenant),
        ),
    );

    const results: Record<string, BulkDataResultEntry> = {};
    body.requests.forEach((item, index) => {
        results[item.category] = normalizeSettled(settled[index]);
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
    userToken: any,
    userTenant: any,
): Promise<{ value: any; allowed: boolean; message: string }> {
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
    settled: PromiseSettledResult<{
        value: any;
        allowed: boolean;
        message: string;
    }>,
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

export const POST = apiHandler({ POST: getBulkDataRoute });
