// roles/registry.ts
export type Permission = string; // e.g. "plans:read", "plans:update", "tenants.fields:industry:update"
type FieldActions = Partial<{
    read: string[] | ["*"];
    update: string[] | ["*"];
    create: string[] | ["*"]; // for array elements / dynamic fields
    delete: string[] | ["*"]; // for array elements / dynamic fields
}>;
export type FieldPermissions = {
    // category -> per-action whitelists of field names
    [category: string]: FieldActions;
};

export type RoleTemplate = {
    key: string; // stored in DB (userTenants.role)
    label: string; // what you show in UI for this industry
    inherits?: string[]; // optional role inheritance
    permissions: Permission[];
    fieldPermissions?: FieldPermissions;
};

export type IndustryRoles = Record<string, RoleTemplate>; // key -> template

export const industryRoleRegistry: Record<
    "weddings" | "gyms" | string,
    IndustryRoles
> = {
    system: {
        owner: {
            key: "owner",
            label: "owner",
            permissions: [
                "plans:*",
                "invoices:*",
                "tenants:*",
                "userTenants:*",
                "invites:*",
                "subscriptions:*",
                "memberships:*",
                "merchantAccounts:*",
                "addons:*",
                "applied_addons:*",
                "filterPresets:*",
            ],
            fieldPermissions: {
                userTenants: {
                    read: ["role", "status"],
                },
                invites: {
                    read: ["account", "role", "status", "expiresAt"],
                },
            },
        },
        user: {
            key: "user",
            label: "user",
            permissions: [
                "plans:*",
                "tenants:read",
                "tenants:update",
                "invites:read",
                "invites:update",
                "filterPresets:*",
            ],
        },
    },
    weddings: {
        owner: {
            key: "owner",
            label: "Owner",
            permissions: [
                "plans:*",
                "tenants:*",
                "userTenants:*",
                "invites:*",
                "invoices:*",
                "subscriptions:*",
                "contacts:*",
                "merchantAccounts:*",
                "projects:*",
                "tasks:*",
                "expenses:*",
                "weddings:*",
                "memberships:*",
                "interests:*",
                "addons:*",
                "applied_plans:*",
                "applied_addons:*",
                "roles:*",
                "notifications:*",
                "checkoutSessions:*",
                "filterPresets:*",
                "fileSystem:*",
            ],
        },
        admin: {
            key: "admin",
            label: "Admin",
            permissions: [
                "plans:*",
                "tenants:*",
                "userTenants:*",
                "invites:*",
                "subscriptions:*",
                "contacts:*",
                "merchantAccounts:*",
                "projects:*",
                "tasks:*",
                "expenses:*",
                "weddings:*",
                "interests:*",
                "addons:*",
                "applied_addons:*",
                "roles:*",
                "filterPresets:*",
            ],
        },
        videographer: {
            key: "videographer",
            label: "Videographer",
            permissions: [
                "tasks:read",
                "userTenants:*",
                "projects:read",
                "weddings:read",
                "plans:read",
                "interests:read",
                "memberships:read",
                "notifications:read",
                "notifications:update",
                "notifications:delete",
                "applied_plans:read",
                "applied_addons:read",
                "interests:create",
                "tasks:update",
                "filterPresets:*",
            ],
            fieldPermissions: {
                projects: {
                    read: ["title", "seqId", "_id"],
                },
                plans: {
                    read: ["name", "seqId", "code", "_id"],
                },
                tasks: {
                    update: ["description"],
                },
            },
        },
        editor: {
            key: "editor",
            label: "Editor",
            permissions: ["assets:read", "projects:update"],
        },
        user: {
            key: "user",
            label: "user",
            permissions: [
                "tenants:read",
                "invites:read",
                "invites:update",
                "projects:read",
                "plans:read",
                "weddings:read",
                "tasks:*",
                "filterPresets:*",
            ],
            fieldPermissions: {
                projects: {
                    read: ["title", "plan"],
                },
                plans: {
                    read: ["_id", "name"],
                },
            },
        },
    },
    gyms: {
        owner: { key: "owner", label: "Owner", permissions: ["*"] },
        admin: {
            key: "admin",
            label: "Admin",
            permissions: ["members:*", "plans:*", "invites:*"],
        },
        trainer: {
            key: "trainer",
            label: "Trainer",
            permissions: ["members:read", "sessions:update"],
        },
        subscriber: {
            key: "subscriber",
            label: "Subscriber",
            permissions: ["plans:read"],
        },
        viewer: {
            key: "viewer",
            label: "Viewer",
            permissions: ["tenants:read", "plans:read"],
        },
    },
};
