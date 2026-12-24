// roles/registry.ts
// Relative imports: the MCP server `require`s this file without the `@/` alias.
import { serverSettings } from "@moix197/product/server";
import { industryRegistry } from "../../industries/registry";
import { addProductRoles } from "./productRoles";
import { buildProductRoleSets } from "./productRoleSets";
import { buildIndustryRoleRegistry } from "./standardRoles";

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
  // Hierarchy rank (higher = more privileged). A member may only manage
  // memberships and assign roles ranked at or below their own (see
  // server-helpers membershipGuard). Roles without a rank cannot manage members.
  rank: number;
};

export type IndustryRoles = Record<string, RoleTemplate>; // key -> template

// Hand-written sets for `roles: "custom"` registry entries. Entries with
// `roles: "standard"` get the preset from `standardRoles.ts` instead.
const customIndustryRoles: Record<
  "weddings" | "gyms" | string,
  IndustryRoles
> = {
  system: {
    owner: {
      key: "owner",
      rank: 100,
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
        "userPreferences:*",
        // Observability — pre-granted in Phase 2 so Phases 3 & 4 configs
        // are immediately accessible to system owner upon creation,
        // without a follow-up RBAC edit. See plans/observability-completion.md.
        "queueJobHistory:*",
        "userActivity:*",
      ],
      globalVisibility: ["*"], // System owner sees all items in all categories
    },
    user: {
      key: "user",
      rank: 10,
      label: "user",
      permissions: [
        // Platform plan prices are owner-only; members may only view them.
        "plans:read",
        "tenants:read",
        "tenants:update",
        "tenants:create",
        "invites:read",
        "invites:update",
        "filterPresets:*",
        "userPreferences:*",
      ],
    },
  },
  weddings: {
    owner: {
      key: "owner",
      rank: 100,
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
        "shoot_sessions:*",
        "roles:read",
        "notifications:*",
        "checkoutSessions:*",
        "filterPresets:*",
        "userPreferences:*",
        "fileSystem:*",
        "comments:*",
        "tenants:create",
        "tenants:read",
        "tenants:update",
        "userTenants:create",
        "userTenants:read",
        "userTenants:update",
        "userTenants:delete",
        "emailIntegrations:*",
        "incomingEmails:read",
        "incomingEmails:update",
        "discardedEmails:read",
        // aiEmailDrafts:* exposes cross-category data via contextSnapshot — owner/admin only
        "aiEmailDrafts:*",
        "aiContexts:*",
      ],
      globalVisibility: ["*"], // Sees all items in every category it has permission for
      fieldPermissions: {
        incomingEmails: {
          update: ["mailboxStatus"],
        },
        aiEmailDrafts: {
          update: ["editedReply", "status"],
        },
      },
    },
    powerAdmin: {
      key: "powerAdmin",
      rank: 90,
      label: "power admin",
      inherits: ["owner"],
      globalVisibility: ["*"], // Sees all items in every category it has permission for
      permissions: [],
    },
    admin: {
      key: "admin",
      rank: 80,
      label: "Admin",
      globalVisibility: ["*"], // Sees all items in every category it has permission for
      permissions: [
        // Member management only; tenant deletion is owner-only and the
        // membership guard stops admins from touching higher-ranked members.
        "userTenants:create",
        "userTenants:read",
        "userTenants:update",
        "userTenants:delete",
        "tenants:read",
        "tenants:update",
        "projects:*",
        "tasks:*",
        "weddings:*",
        "plans:*",
        "applied_plans:*",
        "applied_addons:*",
        "applied_expenses:*",
        "deliverables:*",
        "applied_deliverables:*",
        "shoot_sessions:*",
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
        "userPreferences:*",
        "incomingEmails:read",
        "discardedEmails:read",
        // aiEmailDrafts exposes cross-category data via contextSnapshot — owner/admin only
        "aiEmailDrafts:read",
        "aiEmailDrafts:update",
        "aiContexts:read",
        "aiContexts:update",
      ],
      fieldPermissions: {
        // status changes are further limited by AI_DRAFT_USER_TRANSITIONS (beforeUpdate)
        aiEmailDrafts: {
          update: ["editedReply", "status"],
        },
      },
    },
    projectDirector: {
      key: "projectDirector",
      rank: 60,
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
        "shoot_sessions:*",
        "fileSystem:*",
        "comments:*",
        "filterPresets:*",
        "userPreferences:*",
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
      rank: 50,
      label: "peroject lead",
      permissions: [
        "tasks:*",
        "notifications:*",
        "memberships:*",
        "interests:*",
        "fileSystem:*",
        "comments:*",
        "filterPresets:*",
        "userPreferences:*",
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
        "shoot_sessions:read",
        "shoot_sessions:update",
      ],
    },
    videographer: {
      key: "videographer",
      rank: 30,
      label: "Videographer",
      permissions: [
        "tenants:read",
        "comments:*",
        "filterPresets:*",
        "userPreferences:*",
        "weddings:read",
        "shoot_sessions:read",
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
          read: ["status", "seqId", "_id", "scope", "scopeId", "userTenantId"],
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
      rank: 30,
      label: "Editor",
      permissions: [
        "tasks:read",
        "tenants:read",
        "userTenants:read",
        "projects:read",
        "weddings:read",
        "shoot_sessions:read",
        "applied_plans:read",
        "interests:read",
        "notifications:read",
        "notifications:update",
        "notifications:delete",
        "filterPresets:*",
        "userPreferences:*",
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
      rank: 0,
      label: "guest",
      permissions: [],
    },
  },
  gyms: {
    owner: {
      key: "owner",
      rank: 100,
      label: "Owner",
      permissions: [
        "*",
        "emailIntegrations:*",
        "incomingEmails:read",
        "incomingEmails:update",
        "discardedEmails:read",
        // aiEmailDrafts:* exposes cross-category data via contextSnapshot — owner/admin only
        "aiEmailDrafts:*",
        "aiContexts:*",
      ],
      globalVisibility: ["*"],
      fieldPermissions: {
        incomingEmails: {
          update: ["mailboxStatus"],
        },
        aiEmailDrafts: {
          update: ["editedReply", "status"],
        },
      },
    },
    admin: {
      key: "admin",
      rank: 80,
      label: "Admin",
      permissions: [
        "members:*",
        "plans:*",
        "invites:*",
        // aiEmailDrafts exposes cross-category data via contextSnapshot — owner/admin only
        "aiEmailDrafts:read",
        "aiEmailDrafts:update",
        "aiContexts:read",
        "aiContexts:update",
        "userPreferences:*",
      ],
      fieldPermissions: {
        // status changes are further limited by AI_DRAFT_USER_TRANSITIONS (beforeUpdate)
        aiEmailDrafts: {
          update: ["editedReply", "status"],
        },
      },
    },
    trainer: {
      key: "trainer",
      rank: 50,
      label: "Trainer",
      permissions: ["members:read", "sessions:update", "userPreferences:*"],
    },
    subscriber: {
      key: "subscriber",
      rank: 10,
      label: "Subscriber",
      permissions: ["plans:read", "userPreferences:*"],
    },
    viewer: {
      key: "viewer",
      rank: 10,
      label: "Viewer",
      permissions: ["tenants:read", "plans:read", "userPreferences:*"],
    },
  },
};

export const industryRoleRegistry: Record<
  "weddings" | "gyms" | string,
  IndustryRoles
> = addProductRoles(
  buildIndustryRoleRegistry(industryRegistry, {
    ...customIndustryRoles,
    ...buildProductRoleSets(serverSettings.roleSets, industryRegistry, customIndustryRoles),
  }),
  industryRegistry,
  serverSettings.roles,
);
