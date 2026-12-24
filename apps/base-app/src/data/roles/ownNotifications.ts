/**
 * Everyone who works in a workspace reads their own notifications and marks
 * them read, whatever their role lists: core's roles and those an app writes.
 * Only the own ones: `data.scope: "userOnly"` of the category pins each read
 * and write to the caller's membership, for every role. Relative imports: the
 * MCP server loads the registry.
 */
import type { IndustryRoles, RoleTemplate } from "./registry";

/** Not `create`: only the server writes notifications. Not `delete` either. */
const OWN_NOTIFICATIONS: readonly string[] = ["notifications:read", "notifications:update"];
const COVERS_ALL: readonly string[] = ["*", "notifications:*"];

function withOwn(role: RoleTemplate): RoleTemplate {
    const { permissions } = role;
    // A role without any right stays without: live updates go to every role that holds one.
    if (permissions.length === 0 || permissions.some((held) => COVERS_ALL.includes(held))) return role;
    return { ...role, permissions: [...new Set([...permissions, ...OWN_NOTIFICATIONS])] };
}

/** The same roles, each with the right to its own notifications. */
export function withOwnNotifications(roles: IndustryRoles): IndustryRoles {
    return Object.fromEntries(Object.entries(roles).map(([key, role]) => [key, withOwn(role)]));
}
