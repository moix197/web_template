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
  string,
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
      permissions: ["members:read", "sessions:update", "userTenants:readOwn", "userPreferences:*"],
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
      permissions: ["tenants:read", "plans:read", "userTenants:readOwn", "userPreferences:*"],
    },
  },
};

export const industryRoleRegistry: Record<
  string,
  IndustryRoles
> = addProductRoles(
  buildIndustryRoleRegistry(industryRegistry, {
    ...customIndustryRoles,
    ...buildProductRoleSets(serverSettings.roleSets, industryRegistry, customIndustryRoles),
  }),
  industryRegistry,
  serverSettings.roles,
);
