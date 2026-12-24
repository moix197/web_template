/** Roles next to core's owner, member and viewer. The keys are stored with each member: never rename one. */
import type { ProductRole } from "@moix197/helpers";

/** Does the visits: sees them and reports on them, without the orders or the other members. */
const assistant: ProductRole = {
    key: "assistant",
    label: "Assistant",
    rank: 20,
    permissions: ["tenants:read", "userTenants:readOwn", "visits:read", "visits:update", "userPreferences:*"],
    fieldPermissions: { visits: { update: ["status", "notes"] } },
};

export const servicesRoles: readonly ProductRole[] = [assistant];
