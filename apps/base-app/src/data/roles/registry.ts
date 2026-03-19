// roles/registry.ts
export type Permission = string; // e.g. "plans:read", "plans:update", "tenants.fields:industry:update"

// Scope-based field list (for "related" categories like comments)
type ScopeFieldList = Record<string, string[] | ["*"]>;

// Field list can be either simple array OR scope-based object
type FieldList = string[] | ["*"] | ScopeFieldList;

type FieldActions = Partial<{
    read: FieldList;
    update: FieldList;
    create: FieldList; // for array elements / dynamic fields
    delete: FieldList; // for array elements / dynamic fields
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
    globalVisibility?: string[]; // categories where role sees ALL items (["*"] = all categories)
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
            globalVisibility: ["*"], // System owner sees all items in all categories
        },
        user: {
            key: "user",
            label: "user",
            permissions: [
                "plans:*",
                "tenants:read",
                "tenants:update",
                "tenants:create",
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
                "applied_expenses:*",
                "deliverables:*",
                "applied_deliverables:*",
                "roles:read",
                "notifications:*",
                "checkoutSessions:*",
                "filterPresets:*",
                "fileSystem:*",
                "comments:*",
                "tenants:create",
                "tenants:read",
                "tenants:update",
                "userTenants:create",
                "userTenants:read",
                "userTenants:update",
                "emailIntegrations:*",
                "incomingEmails:read",
                // aiEmailDrafts:* exposes cross-category data via contextSnapshot — owner/admin only
                "aiEmailDrafts:*",
            ],
            globalVisibility: ["projects", "tasks"], // Owner sees all items in all categories
        },
        powerAdmin: {
            key: "powerAdmin",
            label: "power admin",
            inherits: ["owner"],
            globalVisibility: ["projects", "tasks"], // Owner sees all items in all categories
            permissions: [],
        },
        admin: {
            key: "admin",
            label: "Admin",
            globalVisibility: ["projects", "tasks"], // Owner sees all items in all categories
            permissions: [
                "userTenants:*",
                "tenants:*",
                "projects:*",
                "tasks:*",
                "weddings:*",
                "plans:*",
                "applied_plans:*",
                "applied_addons:*",
                "applied_expenses:*",
                "deliverables:*",
                "applied_deliverables:*",
                "contacts:*",
                "expense:*",
                "invites:*",
                "subscriptions:*",
                "contacts:*",
                "memberships:*",
                "expenses:*",
                "interests:*",
                "addons:*",
                "comments:*",
                "fileSystem:*",
                "roles:read",
                "filterPresets:*",
                "incomingEmails:read",
                // aiEmailDrafts exposes cross-category data via contextSnapshot — owner/admin only
                "aiEmailDrafts:read",
                "aiEmailDrafts:update",
            ],
        },
        projectDirector: {
            key: "projectDirector",
            label: "project director",
            permissions: [
                "tasks:*",
                "notifications:*",
                "interests:*",
                "memberships:*",
                "applied_plans:*",
                "applied_addons:*",
                "applied_expenses:*",
                "deliverables:read",
                "applied_deliverables:*",
                "fileSystem:*",
                "comments:*",
                "filterPresets:*",
                "projects:create",
                "projects:read",
                "projects:update",
                "weddings:create",
                "weddings:read",
                "weddings:update",
                "contacts:create",
                "contacts:read",
                "contacts:update",
                "plans:read",
                "addons:read",
            ],
        },
        projectLead: {
            key: "projectLead",
            label: "peroject lead",
            permissions: [
                "tasks:*",
                "notifications:*",
                "memberships:*",
                "interests:*",
                "fileSystem:*",
                "comments:*",
                "filterPresets:*",
                "contacts:create",
                "contacts:read",
                "contacts:update",
                "interests:create",
                "interests:read",
                "interests:update",
                "projects:read",
                "projects:update",
                "weddings:read",
                "weddings:update",
                "plans:read",
                "addons:read",
                "applied_plans:read",
                "applied_addons:read",
                "applied_expenses:read",
                "deliverables:read",
                "applied_deliverables:read",
            ],
        },
        videographer: {
            key: "videographer",
            label: "Videographer",
            permissions: [
                "tenants:read",
                "comments:*",
                "filterPresets:*",
                "weddings:read",
                "applied_plans:read",
                "interests:create",
                "userTenants:read",
                "interests:read",
                "notifications:read",
                "notifications:update",
                "notifications:delete",
                "memberships:read",
                "tasks:read",
            ],
            fieldPermissions: {
                projects: {
                    read: ["title", "seqId", "_id"],
                },
                applied_plans: {
                    read: ["planName", "seqId", "_id"],
                },
                tasks: {
                    update: ["status", "deliverables"],
                    read: [
                        "title",
                        "priority",
                        "status",
                        "dueAt",
                        "description",
                        "deliverables",
                        "seqId",
                        "scope",
                        "scopeId",
                        "data",
                        "dataId",
                        "_id",
                    ],
                },
                weddings: {
                    read: [
                        "city",
                        "couple",
                        "couple.partnerA",
                        "couple.partnerB",
                        "timeline",
                        "segments",
                        "eventDate",
                        "notes",
                        "startAt",
                        "endAt",
                        "hours",
                        "location.name",
                        "location.address",
                        "location.room",
                        "documentReference",
                        "_id",
                        "seqId",
                    ],
                },
                interests: {
                    read: [
                        "status",
                        "seqId",
                        "_id",
                        "scope",
                        "scopeId",
                        "userTenantId",
                    ],
                    create: ["*"],
                },

                /*comments: {
                    read: {
                        // Scope-based: Different access per parent type
                        wedding_videography_tasks: ["*"],           // All fields for task comments
                        videography_projects: [],           // No fields for project comments
                        weddings: [],                       // No fields for wedding comments
                    },
                    create: {
                        wedding_videography_tasks: ["*"],           // Can create task comments
                        videography_projects: [],           // Can't create project comments
                        weddings: [],                       // Can't create wedding comments
                    },
                },*/
                fileSystem: {
                    read: {
                        tasks: ["*"],
                        weddings: [],
                    },
                },

                comments: {
                    read: {
                        tasks: ["*"],
                    },
                    delete: {
                        tasks: ["*"],
                    },
                    create: {
                        tasks: ["*"],
                    },
                    update: {
                        tasks: ["*"],
                    },
                },
            },
        },
        editor: {
            key: "editor",
            label: "Editor",
            permissions: [
                "tasks:read",
                "tenants:*",
                "userTenants:*",
                "projects:read",
                "weddings:read",
                "applied_plans:read",
                "interests:read",
                "notifications:read",
                "notifications:update",
                "notifications:delete",
                "filterPresets:*",
            ],
            fieldPermissions: {
                projects: {
                    read: ["title", "seqId", "_id"],
                },
                applied_plans: {
                    read: ["planName", "seqId", "_id"],
                },
                tasks: {
                    update: ["status", "deliverables"],
                    read: [
                        "title",
                        "priority",
                        "status",
                        "description",
                        "deliverables",
                        "seqId",
                        "scope",
                        "scopeId",
                        "data",
                        "dataId",
                        "_id",
                    ],
                },
                weddings: {
                    read: [
                        "city",
                        "couple",
                        "couple.partnerA",
                        "couple.partnerB",
                        "timeline",
                        "segments",
                        "notes",
                        "_id",
                        "seqId",
                    ],
                },
                interests: {
                    read: ["status", "seqId", "_id", "scope", "scopeId"],
                    create: ["*"],
                },

                /*comments: {
                    read: {
                        // Scope-based: Different access per parent type
                        wedding_videography_tasks: ["*"],           // All fields for task comments
                        videography_projects: [],           // No fields for project comments
                        weddings: [],                       // No fields for wedding comments
                    },
                    create: {
                        wedding_videography_tasks: ["*"],           // Can create task comments
                        videography_projects: [],           // Can't create project comments
                        weddings: [],                       // Can't create wedding comments
                    },
                },*/
                fileSystem: {
                    read: {
                        tasks: ["*"],
                        weddings: [],
                    },
                },

                comments: {
                    read: {
                        tasks: ["*"],
                    },
                    delete: {
                        tasks: ["*"],
                    },
                    create: {
                        tasks: ["*"],
                    },
                    update: {
                        tasks: ["*"],
                    },
                },
            },
        },
        guest: {
            key: "guest",
            label: "guest",
            permissions: [],
        },
    },
    gyms: {
        owner: {
            key: "owner",
            label: "Owner",
            permissions: [
                "*",
                "emailIntegrations:*",
                "incomingEmails:read",
                // aiEmailDrafts:* exposes cross-category data via contextSnapshot — owner/admin only
                "aiEmailDrafts:*",
            ],
        },
        admin: {
            key: "admin",
            label: "Admin",
            permissions: [
                "members:*",
                "plans:*",
                "invites:*",
                // aiEmailDrafts exposes cross-category data via contextSnapshot — owner/admin only
                "aiEmailDrafts:read",
                "aiEmailDrafts:update",
            ],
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
