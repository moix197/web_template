import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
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
        throw new UserFacingError(
            "User tenant membership not found - you may not have access to this workspace"
        );
    }

    const industry = userTenant.tenantId?.industry;
    const userRole = userTenant.role;

    if (!industry || !userRole) {
        throw new UserFacingError("Invalid user tenant data - missing industry or role");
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
        message: "Configs filtered successfully",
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
                    throw new UserFacingError("Tenant slug is required");
                }
                const tenant = await checkIfItemExistsOnDb({
                    category: "tenants",
                    data: { slug: tenantSlug },
                    models: basicModels,
                });
                if (!tenant) {
                    throw new UserFacingError("Tenant not found", 404);
                }
                return tenant._id.toString();
            },
        },
    },
);
