/**
 * A whole role set, as an industry can bring in `roleSets`: an owner spelled out
 * category by category, one that inherits it, an administrator, and a role with
 * no rights. Core's rules must hold for them too.
 * Pass it to `setAuthConfig` in place of `industryRoleRegistry`.
 */
import { industryRoleRegistry, type IndustryRoles } from "@/data/roles/registry";
import { withOwnNotifications } from "@/data/roles/ownNotifications";

/** What a person may change on an email and on a draft: the rest is the pipeline's. */
const emailFields = { incomingEmails: { update: ["mailboxStatus"] }, aiEmailDrafts: { update: ["editedReply", "status"] } };

export const writtenRoles = {
    owner: {
        key: "owner",
        label: "Owner",
        rank: 100,
        permissions: [
            "repairs:*", "appointments:*", "inspections:*", "contacts:*", "comments:*", "notifications:*", "memberships:*", "fileSystem:*",
            "filterPresets:*", "userPreferences:*", "plans:*", "addons:*", "invoices:*", "subscriptions:*", "merchantAccounts:*", "checkoutSessions:*",
            "invites:*", "roles:read", "tenants:create", "tenants:read", "tenants:update",
            "userTenants:create", "userTenants:read", "userTenants:update", "userTenants:delete",
            "emailIntegrations:*", "incomingEmails:read", "incomingEmails:update", "discardedEmails:read", "aiEmailDrafts:*", "aiContexts:*",
        ],
        globalVisibility: ["*"],
        fieldPermissions: emailFields,
    },
    powerAdmin: { key: "powerAdmin", label: "Power admin", rank: 90, inherits: ["owner"], permissions: [], globalVisibility: ["*"] },
    admin: {
        key: "admin",
        label: "Admin",
        rank: 80,
        permissions: [
            "repairs:*", "appointments:*", "inspections:*", "contacts:*", "comments:*", "fileSystem:*", "plans:*", "invites:*", "subscriptions:*",
            "userTenants:create", "userTenants:read", "userTenants:update", "userTenants:delete", "tenants:read", "tenants:update",
            "aiEmailDrafts:read", "aiEmailDrafts:update", "userPreferences:*",
        ],
        globalVisibility: ["*"],
        fieldPermissions: { aiEmailDrafts: emailFields.aiEmailDrafts },
    },
    guest: { key: "guest", label: "Guest", rank: 0, permissions: [] },
} satisfies IndustryRoles;

export const exampleRoleRegistry: Record<string, IndustryRoles> = {
    ...industryRoleRegistry,
    workshop: { ...industryRoleRegistry.workshop, ...withOwnNotifications(writtenRoles) },
};
