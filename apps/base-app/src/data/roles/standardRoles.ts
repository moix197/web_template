/**
 * Role sets derived from the industry registry (plans/in-progress/industry-registry.md).
 *
 * `standard` entries get the signed-off least-privilege preset below, built
 * from the entry's own category keys; `custom` entries keep their hand-written
 * set from `registry.ts`. Server-only, like the rest of `data/roles`.
 */
import type { IndustryRegistry } from "../../industries/_core/defineIndustry";
import type { IndustryRoles } from "./registry";

/** On an email and its draft a person changes these; the rest is what the email pipeline wrote. */
export const OWNER_FIELD_LIMITS = {
    incomingEmails: { update: ["mailboxStatus"] },
    aiEmailDrafts: { update: ["editedReply", "status"] },
};

/**
 * owner: everything, on every item of the workspace. member: create/read/update on the industry's own
 * categories, read the workspace, its members and all its contacts (to pick a customer), own preferences. viewer:
 * read-only on own categories and the workspace, own membership and preferences. Only owner
 * manages members, roles, invites and the workspace. `ownNotifications.ts` adds everyone's own notifications.
 */
export function buildStandardRoles(ownCategoryKeys: readonly string[]): IndustryRoles {
    return {
        owner: { key: "owner", label: "Owner", rank: 100, permissions: ["*"], globalVisibility: ["*"], fieldPermissions: OWNER_FIELD_LIMITS },
        member: {
            key: "member",
            label: "Member",
            rank: 50,
            permissions: [
                ...ownCategoryKeys.flatMap((c) => [`${c}:create`, `${c}:read`, `${c}:update`]),
                "contacts:read",
                "tenants:read",
                "userTenants:read",
                "userPreferences:*",
            ],
            // Without it a member would see only the contacts linked to their own membership.
            globalVisibility: ["contacts"],
        },
        viewer: {
            key: "viewer",
            label: "Viewer",
            rank: 10,
            permissions: [...ownCategoryKeys.map((c) => `${c}:read`), "tenants:read", "userTenants:readOwn", "userPreferences:*"],
        },
    };
}

function roleRegistryError(reason: string): Error {
    return new Error(`Role registry: ${reason}`);
}

function hasOwnKey(map: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(map, key);
}

function assertRoleSourcesMatch(
    registry: Pick<IndustryRegistry, "list" | "byKey">,
    customRoles: Readonly<Record<string, IndustryRoles>>,
): void {
    for (const entry of registry.list) {
        const hasCustom = hasOwnKey(customRoles, entry.key);
        if (entry.roles === "custom" && !hasCustom) {
            throw roleRegistryError(`industry "${entry.key}" declares roles: "custom" but has no hand-written role set`);
        }
        if (entry.roles === "standard" && hasCustom) {
            throw roleRegistryError(`industry "${entry.key}" declares roles: "standard" but also has a hand-written role set`);
        }
    }
    for (const key of Object.keys(customRoles)) {
        if (!hasOwnKey(registry.byKey, key)) {
            throw roleRegistryError(`hand-written role set "${key}" has no industry registry entry`);
        }
    }
}

/**
 * `{ ...customRoles, ...standardForEachStandardEntry }`: hand-written sets keep
 * their order, standard entries follow in registration order. Legacy and
 * unknown industries get no entry, so they resolve to no permissions.
 */
export function buildIndustryRoleRegistry(
    registry: Pick<IndustryRegistry, "list" | "byKey">,
    customRoles: Readonly<Record<string, IndustryRoles>>,
): Record<string, IndustryRoles> {
    assertRoleSourcesMatch(registry, customRoles);
    const standard = registry.list
        .filter((entry) => entry.roles === "standard")
        .map((entry) => [entry.key, buildStandardRoles(Object.keys(entry.categories))] as const);
    return { ...customRoles, ...Object.fromEntries(standard) };
}
