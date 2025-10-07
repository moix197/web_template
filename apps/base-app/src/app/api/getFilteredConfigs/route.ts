import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole, filterConfigsForUser } from "@moix197/web_auth";
import { industryRoleRegistry } from "@/data/roles/registry";
import { checkIfItemExistsOnDb } from "@moix197/db/server/crud";

/**
 * API endpoint to fetch filtered configs based on user's role
 * Returns only the fields and actions the user is allowed to see/perform
 * Registry stays server-side only - never exposed to client
 */
async function getFilteredConfigs(req: Request): Promise<any> {
    // Get tenantSlug from query params
    const { searchParams } = new URL(req.url);
    const tenantSlug = searchParams.get("tenantSlug");

    if (!tenantSlug) {
        throw new Error("Tenant slug is required");
    }

    // Look up tenant by slug
    const tenant = await checkIfItemExistsOnDb({
        category: "tenants",
        data: { slug: tenantSlug },
        models: basicModels,
    });

    if (!tenant) {
        throw new Error("Tenant not found");
    }

    // Authenticate user - same pattern as update/create routes
    const { userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["userTenants:read"], // No specific permission needed to get configs
        category: "userTenants",
        data: { tenantId: tenant._id.toString() },
        models: basicModels,
        populate: {
            path: "tenantId",
        },
    });

    if (!userTenant) {
        throw new Error(
            "User tenant membership not found - you may not have access to this workspace"
        );
    }

    const industry = userTenant.tenantId?.industry;
    const userRole = userTenant.role;

    if (!industry || !userRole) {
        throw new Error("Invalid user tenant data - missing industry or role");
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
    /*
    console.log("//////*******************************************");
    console.log("filteredConfigs", filteredConfigs.projects.forms.update);
    console.log("//////*******************************************");
*/
    return {
        message: "Configs filtered successfully",
        value: {
            configs: filteredConfigs,
            userRole,
            industry,
        },
    };
}

export const GET = apiHandler({ GET: getFilteredConfigs });
