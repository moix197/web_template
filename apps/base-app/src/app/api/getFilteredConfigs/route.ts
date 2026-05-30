import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import { filterConfigsForUser } from "@moix197/web_auth";
import { industryRoleRegistry } from "@/data/roles/registry";
import { checkIfItemExistsOnDb } from "@moix197/db/server/crud";

/**
 * API endpoint to fetch filtered configs based on user's role
 * Returns only the fields and actions the user is allowed to see/perform
 * Registry stays server-side only - never exposed to client
 */
async function getFilteredConfigs(): Promise<any> {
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
        },
    };
}

export const GET = apiHandler(
    { GET: getFilteredConfigs },
    {
        auth: {
            action: "read",
            systemRoles: ["owner", "user"],
            requiredPermissions: ["userTenants:read"],
            // Async resolver: the route's pre-migration shape did a
            // tenantSlug → tenant._id DB lookup before calling the
            // guard. Moving it into the resolver preserves the same
            // pre-auth ordering — the throw on missing slug / unknown
            // tenant fires before `requireUserWithRole` runs, just as
            // before. Errors flow through `composeMiddleware`'s outer
            // catch as the standard `{ err: true, message }` envelope.
            tenantIdFrom: async (ctx) => {
                const tenantSlug = ctx.searchParams.get("tenantSlug");
                if (!tenantSlug) {
                    throw new UserFacingError({ key: "errors.tenantSlugRequired", statusCode: 400 });
                }
                const tenant = await checkIfItemExistsOnDb({
                    category: "tenants",
                    data: { slug: tenantSlug },
                    models: basicModels,
                });
                if (!tenant) {
                    throw new UserFacingError({ key: "errors.tenantNotFound", statusCode: 404 });
                }
                return tenant._id.toString();
            },
        },
    },
);
