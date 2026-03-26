import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { withTrustLabel } from "../utils/trustLabel.js";
import { getRbacRegistry } from "./rbacResources.js";

// ---------------------------------------------------------------------------
// Static rule content — curated, stable across deploys
// ---------------------------------------------------------------------------

const HIERARCHY = {
    description: "Three-tier multi-tenant hierarchy. Every piece of data is scoped to one tier.",
    tiers: [
        {
            level: 1,
            name: "System Tenant",
            description: "The root tenant. Owns platform-wide data (plans, payment processors, system users). Identified by SYSTEM_TENANT_ID env var.",
            scopedCollections: ["plans", "invoices", "tenants", "subscriptions", "merchantAccounts", "addons"],
        },
        {
            level: 2,
            name: "Industry Tenant",
            description: "A tenant whose industry key determines which configs, roles, and permissions apply. Created under the System Tenant.",
            scopedCollections: ["userTenants", "invites", "memberships"],
        },
        {
            level: 3,
            name: "Tenant Data",
            description: "All business data owned by a specific tenant. Always filtered by tenantId. Never query without tenantId in the filter.",
            scopedCollections: ["(all category collections — projects, contacts, tasks, etc.)"],
        },
    ],
};

const SCOPING_RULES = {
    userIdVsUserTenantId: {
        rule: "Always use userTenantId for ALL tenant-scoped data, filtering, and permissions. Never use userId in its place.",
        why: "userId is the system-level auth identity (users collection). userTenantId is the tenant-scoped membership (userTenants collection). Mixing them causes data scoping and security bugs.",
        userTenantRecord: "Created when a user joins a tenant — links userId + tenantId into a userTenant document.",
    },
    systemPrefix: {
        rule: "Prefix a category with 'system.' to query across all tenants (no tenantId filter). Omit the prefix for tenant-scoped queries.",
        examples: [
            { call: "useDashboardData('system.plans', setter, false)", meaning: "All plans across all tenants — platform-wide" },
            { call: "useDashboardData('plans', setter)", meaning: "Plans scoped to the active tenant only" },
        ],
        warning: "system.X bypasses tenant isolation. Only use for platform-wide data (tiers, global processors). Never for business data.",
    },
    tenantIdIndexRule: "Every new model needs a compound index on tenantId + primary query field. Never query without tenantId in the filter.",
};

const DASHBOARD_CONFIG = {
    description: "Pattern for fetching tenant-scoped data in client components via the @moix197/dashboard package.",
    hook: "useDashboardData(category, setter, requiresTenant?)",
    params: [
        { name: "category", type: "string", description: "Config category name (e.g. 'projects', 'contacts'). Prefix with 'system.' for platform-wide data." },
        { name: "setter", type: "React setState function", description: "Called with the fetched data array." },
        { name: "requiresTenant", type: "boolean (default: true)", description: "Pass false for system.X queries that do not require an active tenant." },
    ],
    invariant: "Always use useDashboardData — never raw fetch() for dashboard data.",
    relatedPackage: "@moix197/dashboard",
};

const INDUSTRY_CONFIG_RULES = {
    description: "An industry tenant's industry key determines which configs, roles, and permissions are active for that tenant.",
    howIndustryIsResolved: "requireUserWithRole requires populate: { path: 'tenantId' } so that userTenant.tenantId.industry is available for config lookups. Without it, industry is undefined and lookups silently fail.",
    requireUserWithRolePattern: {
        category: "Always 'userTenants' — never the actual data category name.",
        populate: "{ path: 'tenantId' } — required for industry resolution.",
    },
};

// ---------------------------------------------------------------------------
// Resource registration
// ---------------------------------------------------------------------------

export function registerTenantResources(server: McpServer): void {
    server.resource("tenant-rules", "tenant://rules", async (_uri) => {
        // Industry keys come from the live RBAC registry
        const rbac = await getRbacRegistry();
        const industryKeys = Object.keys(rbac).filter((k) => k !== "system");

        const payload = withTrustLabel(
            {
                hierarchy: HIERARCHY,
                scopingRules: SCOPING_RULES,
                industryKeys: {
                    description: "Available industry keys — each maps to a distinct set of configs, roles, and permissions.",
                    keys: industryKeys,
                    systemKey: "system",
                    note: "The 'system' key is reserved for the root System Tenant and is not an industry.",
                },
                dashboardConfig: DASHBOARD_CONFIG,
                industryConfigRules: INDUSTRY_CONFIG_RULES,
            },
            "static-curated",
            "high"
        );

        return {
            contents: [
                {
                    uri: "tenant://rules",
                    text: JSON.stringify(payload, null, 2),
                    mimeType: "application/json",
                },
            ],
        };
    });
}
