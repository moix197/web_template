import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import { isIndustryAvailable } from "@/lib/industryFeatures";
import { industryRegistry } from "@/industries/registry";
import { resolveBranding, type ResolvedBranding } from "@/industries/_core/branding";
import { filterConfigsForUser } from "@moix197/web_auth";
import { industryRoleRegistry } from "@/data/roles/registry";
import { checkIfItemExistsOnDb } from "@moix197/db/server/crud";
import type { PopulatedTenant } from "@moix197/auth/src/types";

interface FilteredConfigsResponse {
    message: string;
    value: {
        configs: ReturnType<typeof filterConfigsForUser>;
        userRole: string;
        industry: string;
        branding: ResolvedBranding;
    };
}

/**
 * API endpoint to fetch filtered configs based on user's role
 * Returns only the fields and actions the user is allowed to see/perform
 * Registry stays server-side only - never exposed to client
 */
async function getFilteredConfigs(): Promise<FilteredConfigsResponse> {
    const ctx = getRequestContext();
    const { userTenant } = ctx;

    if (!userTenant) {
        throw new UserFacingError({ key: "errors.userTenantNotFound", statusCode: 403 });
    }

    const industry = userTenant.tenantId?.industry;
    const userRole = userTenant.role;

    if (!industry || !userRole) {
        throw new UserFacingError({ key: "errors.invalidUserTenantData", statusCode: 400 });
    }

    // Outside ENABLED_INDUSTRIES, or an industry this app no longer has: sign-in works, the workspace does not load.
    if (!isIndustryAvailable(industry)) {
        throw new UserFacingError({ key: "errors.industryNotAvailable", statusCode: 403 });
    }

    // Get base configs for user's industry
    const baseConfigs = getConfigByCategory(industry);

    // Filter configs based on user's role (registry stays on server!)
    const filteredConfigs = filterConfigsForUser(
        baseConfigs,
        userRole,
        industry,
        industryRoleRegistry
    );

    return {
        message: serverT("success.configsFiltered"),
        value: {
            configs: filteredConfigs,
            userRole,
            industry,
            branding: resolveBranding(industryRegistry.byKey[industry]),
        },
    };
}

export const GET = apiHandler(
    { GET: getFilteredConfigs },
    {
        auth: {
            action: "read",
            systemRoles: ["owner", "user"],
            // Only the caller's own active membership is read (role + industry),
            // so this is a membership gate, not a tenant-wide `userTenants:read`
            // (which would lock roles without that grant out of the dashboard).
            tenantRolesFrom: () => ["*"],
            requiredPermissions: [],
            // Resolves tenantSlug → tenant._id before the guard runs. An
            // unknown slug resolves to `undefined` instead of throwing
            // "Tenant not found", so the guard rejects it exactly like a
            // tenant the caller isn't a member of (unauthenticated callers
            // fail the system-role gate first): slugs can't be enumerated.
            tenantIdFrom: async (ctx) => {
                const tenantSlug = ctx.searchParams.get("tenantSlug");
                if (!tenantSlug) {
                    throw new UserFacingError({ key: "errors.tenantSlugRequired", statusCode: 400 });
                }
                const tenant = await checkIfItemExistsOnDb<Pick<PopulatedTenant, "_id">>({
                    category: "tenants",
                    data: { slug: tenantSlug },
                    models: basicModels,
                    skipNotFound: true,
                });
                return tenant?._id?.toString();
            },
        },
    },
);
