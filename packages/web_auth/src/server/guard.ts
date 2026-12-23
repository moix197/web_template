import {
  config,
  getIndustryRoleRegistry,
  type CategoryConfigRegistry,
} from "../../config";
import { getVerifiedSessionUser } from "./sessionUser";
import { ForbiddenError } from "./forbiddenError";
import {
  Action,
  canDoCategory,
  expandPermissions,
  getFieldWhitelist,
  hasAll,
  hasAnyPerm,
  pickAllowedRoles,
  roleAllowed,
  Roles,
} from "./helpers";
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import type { MembershipStatus } from "@moix197/helpers/src/types/statusTypes";
import type {
  AuthenticatedUserTenant,
  ForwardedModels,
  PopulateOption,
  CategoryAccessConfig,
  GuardFormField,
  ItemLookup,
  VerifiedSessionUser,
} from "../types";
import type { JWT } from "next-auth/jwt";

// invited/paused/banned memberships grant nothing until they are active.
const ACTIVE_MEMBERSHIP: MembershipStatus = "active";

export type RequireParams = {
  req: Request;

  // OPTION A: old way (explicit arrays)
  allowedSystemRoles?: string[];
  allowedTenantRoles?: string[];
  requiredPermissions?: string[];

  // OPTION B: config-driven (pass your per-category config and action)
  configsForCategory?: CategoryConfigRegistry; // e.g., activeTenantConfigs
  action?: Action; // "create" | "read" | "update" | "delete"

  // membership lookup
  category: string; // typically "userTenants"
  models?: ForwardedModels;
  data?: { tenantId?: unknown }; // request-derived; validated as an ObjectId string below
  secret?: string;
  populate?: PopulateOption; // always { path: "tenantId" } (see AuthenticatedUserTenant)
  checkIfItemExistsOnDb?: ItemLookup | null; // injected to keep this util pure
};

/** What `requireUserWithRole` resolves to. */
export type RequireUserResult = {
  userToken: VerifiedSessionUser<JWT>;
  /** Active membership for `data.tenantId`; null when no tenant check ran. */
  userTenant: AuthenticatedUserTenant | null;
  roles: { systemRole: string | null; tenantRole: string | null };
  enforced: { system: string[]; tenant: string[]; action: Action };
};

/**
 * `registry[category]`; a missing registry throws the TypeError the direct
 * `configsForCategory[category]` read did.
 */
function categoryConfigOf(
  registry: CategoryConfigRegistry | undefined,
  category: string,
): CategoryAccessConfig | undefined {
  if (!registry) {
    throw new TypeError(
      `Cannot read properties of undefined (reading '${category}')`,
    );
  }
  return registry[category];
}

async function requireUserWithRole({
  req,
  allowedSystemRoles = [],
  allowedTenantRoles = [],
  requiredPermissions,
  configsForCategory = config.basicConfigs,
  action = "read",
  category,
  models = config.basicModels,
  data,
  secret = config.secret,
  populate,
  checkIfItemExistsOnDb = config?.checkIfItemExistsOnDb, // pass your config.checkIfItemExistsOnDb here
}: RequireParams): Promise<RequireUserResult> {
  // Bans, demotions and deletions apply on this request: the token's own
  // `role` is replaced by the current `users.role` (fails closed).
  const token = await getVerifiedSessionUser({
    req,
    secret,
    models,
    checkIfItemExistsOnDb,
  });
  const systemRole = token.role ?? null;

  // Decide allow-lists (explicit wins; else config; else empty)
  const { allowedSystemRoles: sysAllowed, allowedTenantRoles: tenAllowed } =
    pickAllowedRoles({
      explicitSystem: allowedSystemRoles,
      explicitTenant: allowedTenantRoles,
      configForCategory: categoryConfigOf(configsForCategory, category),
      action,
    });

  const checksTenant = tenAllowed.length > 0 || (requiredPermissions?.length ?? 0) > 0;
  // A tenant id nobody checks reads like a membership check but is none.
  if (!checksTenant && data?.tenantId != null) {
    throw new Error(
      "Server misconfiguration: requireUserWithRole got a tenantId but no tenant roles or permissions to check it with.",
    );
  }

  // -------- System role gate (if configured) --------
  if (sysAllowed.length > 0 && !roleAllowed(sysAllowed, systemRole)) {
    throw new ForbiddenError("You don't have the required system permissions.");
  }

  // If no tenant allow-list given, we stop here (system-only access).
  // If tenant list is provided, we must validate tenant membership and role.
  // Look up this user's membership for the tenant

  let userTenant: AuthenticatedUserTenant | null = null;
  let tenantRole: string | null = null;

  // Any membership lookup must be pinned to an explicit tenant: without it the
  // query would match whichever membership the user has first.
  if (checksTenant) {
    userTenant = await findMembershipForTenant({
      tenantId: data?.tenantId,
      userId: token?.id,
      models,
      populate,
      checkIfItemExistsOnDb,
    });
  }

  if (tenAllowed.length > 0) {
    tenantRole = userTenant?.role ?? null;

    if (
      tenAllowed.length > 0 &&
      !roleAllowed(tenAllowed, tenantRole) &&
      !requiredPermissions?.length
    ) {
      throw new ForbiddenError(
        "You don't have the required permissions in this workspace.",
      );
    }
  }

  if (requiredPermissions?.length) {
    const industry = userTenant?.tenantId?.industry;
    if (!industry) throw new Error("Missing industry for permission check.");
    const roleKey = userTenant?.role; // from your membership
    const permSet = expandPermissions(industry, roleKey);

    if (!hasAll(permSet, requiredPermissions)) {
      // Before throwing error, check if user has scope-based field permissions
      // Extract category from permission (e.g., "comments:read" -> "comments")
      const categoryMatch = requiredPermissions[0]?.match(/^([^:]+):/);
      const category = categoryMatch?.[1];

      if (category) {
        const roleTemplate =
          getIndustryRoleRegistry()[industry]?.[String(roleKey)];
        const fieldPermsForCategory =
          roleTemplate?.fieldPermissions?.[category]?.[action];

        // If user has scope-based field permissions (object format), allow request to continue
        // The actual field restrictions will be enforced by allowedFieldsForAction
        if (
          fieldPermsForCategory &&
          typeof fieldPermsForCategory === "object" &&
          !Array.isArray(fieldPermsForCategory)
        ) {
          // Scope-based permissions exist (e.g., { tasks: ["*"], projects: [] })
          // Security is maintained by allowedFieldsForAction which checks actual scope access
          return {
            userToken: token,
            userTenant,
            roles: { systemRole, tenantRole },
            enforced: {
              system: sysAllowed,
              tenant: tenAllowed,
              action,
            },
          };
        }
      }

      throw new ForbiddenError(
        "You don't have the required permissions to perform that action",
      );
    }
  }

  return {
    userToken: token,
    userTenant,
    roles: { systemRole, tenantRole },
    enforced: { system: sysAllowed, tenant: tenAllowed, action },
  };
}

async function findMembershipForTenant({
  tenantId,
  userId,
  models,
  populate,
  checkIfItemExistsOnDb,
}: {
  tenantId: unknown;
  userId: unknown;
  models: ForwardedModels | undefined;
  populate?: PopulateOption;
  checkIfItemExistsOnDb?: ItemLookup | null;
}): Promise<AuthenticatedUserTenant | null> {
  if (!isObjectIdString(tenantId)) {
    throw new Error("We could not find the workspace related to this user.");
  }
  if (typeof userId !== "string" || !userId) {
    throw new Error("You need to be logged in to perform this action.");
  }
  if (!checkIfItemExistsOnDb) {
    throw new Error("Server misconfiguration: missing checkIfItemExistsOnDb.");
  }
  return checkIfItemExistsOnDb({
    category: "userTenants",
    models,
    data: { tenantId, userId, status: ACTIVE_MEMBERSHIP },
    populate,
  });
}

/**
 * Returns a Set of field names the user can act on for `action`.
 * If a field lacks `access[action]`, it inherits the category access (canDoCategory).
 */

function allowedFieldsForAction(
  configForCategory: CategoryAccessConfig | null | undefined,
  action: Action,
  roles: Roles,
  opts: {
    categoryName: string;
    industry: string;
    tenantRoleKey?: string | null;
    parentCategory?: string; // ← NEW: scope/parent category for scope-based permissions
  },
): Set<string> {
  const { categoryName, industry, tenantRoleKey, parentCategory } = opts;

  // Skip role validation for categories configured to allow it
  // Use case: tenant/workspace creation, user self-registration
  if (action === "create" && configForCategory?.skipRoleCheckForCreate) {
    return new Set<string>(
      getFormValues(configForCategory, action).map((f) => f.name),
    );
  }

  // Check category-level permission first

  const perms = expandPermissions(industry, tenantRoleKey);
  const hasCategoryPermission = hasAnyPerm(perms, [
    `${categoryName}:${action}`,
  ]);

  // Check for scope-based field permissions before denying
  // This allows field permissions to grant access even without category-level permission
  const scopeFieldCap = getFieldWhitelist(
    industry,
    tenantRoleKey,
    categoryName,
    action,
    parentCategory,
  );

  const hasScopePermissions = scopeFieldCap !== null && scopeFieldCap.size > 0;

  // Allow access if EITHER category permission OR scope-based field permissions exist

  if (!hasCategoryPermission && !hasScopePermissions) {
    return new Set<string>();
  }

  const formValues = getFormValues(configForCategory, action);
  const base = new Set<string>();

  for (const formValue of formValues) {
    const fieldRoleList = formValue?.access?.[action] as string[] | undefined;
    const explicitPerms = formValue?.access?.[`${action}Perms` as const] as
      | string[]
      | undefined;

    const cfgPass = fieldRoleList
      ? roleAllowed(fieldRoleList, roles.tenantRole)
      : canDoCategory(configForCategory, action as "read" | "update", roles);

    const implicitPerms = [
      `${categoryName}.fields:${formValue.name}:${action}`,
      `${categoryName}:${action}`,
    ];
    const permPass = hasAnyPerm(
      perms,
      explicitPerms?.length ? explicitPerms : implicitPerms,
    );
    // A registry fieldPermissions whitelist grants its own fields even
    // without a category-level permission (the cap below still applies).
    const fieldGrant =
      hasScopePermissions &&
      (scopeFieldCap.has("*") || scopeFieldCap.has(formValue.name));

    if (cfgPass || permPass || fieldGrant) base.add(formValue.name);
  }

  // Optional virtual toggle
  if (
    action === "update" &&
    configForCategory?.forms?.update?.hasSepareteActivationToggle
  ) {
    const togRoles =
      configForCategory?.forms?.update?.activationAccess?.update ??
      configForCategory?.access?.tenant?.update ??
      [];

    const rolePass = roleAllowed(togRoles, roles.tenantRole);
    const permPass = hasAnyPerm(perms, [
      `${categoryName}.fields:isActive:update`,
      `${categoryName}:${action}`,
    ]);
    if (rolePass || permPass) base.add("isActive");
  }

  // --- APPLY FIELD CAP (whitelist) from registry ---

  const cap = scopeFieldCap;
  if (!cap || cap.has("*")) return base; // no cap

  // intersect
  const out = new Set<string>();
  for (const name of base) if (cap.has(name)) out.add(name);

  return out;
}

// A missing or malformed form grants no fields (fail closed, never throws):
// e.g. `forms.create: []` would otherwise yield Array.prototype.values.
type FormValue = GuardFormField;

function isFormValue(value: unknown): value is FormValue {
  return typeof readProperty(value, "name") === "string";
}

function getFormValues(configForCategory: unknown, action: Action): FormValue[] {
  const form = readProperty(readProperty(configForCategory, "forms"), action);
  const values = readProperty(form, "values");
  return Array.isArray(values) ? values.filter(isFormValue) : [];
}

/**
 * Checks if user has permission to delete an item.
 * For scope-based categories (like comments), checks field-level delete restrictions.
 *
 * @throws ForbiddenError (403) if user doesn't have permission to delete
 */
function requireDeletePermission(
  categoryConfig: CategoryAccessConfig | null | undefined,
  opts: {
    categoryName: string;
    industry: string;
    tenantRoleKey?: string | null;
    parentCategory?: string; // For scope-based categories
  },
): void {
  const { categoryName, industry, tenantRoleKey, parentCategory } = opts;

  // Check category-level delete permission
  const perms = expandPermissions(industry, tenantRoleKey);
  const hasCategoryPermission = hasAnyPerm(perms, [`${categoryName}:delete`]);

  if (!hasCategoryPermission) {
    throw new ForbiddenError("You don't have permission to delete this item");
  }

  // For scope-based categories, check field-level restrictions
  if (categoryConfig?.data?.scope === "related" && parentCategory) {
    const cap = getFieldWhitelist(
      industry,
      tenantRoleKey,
      categoryName,
      "delete",
      parentCategory,
    );

    // If cap is explicitly empty Set, deny delete
    // null = no restrictions (allow), Set([]) = explicit deny, Set([...]) = allow
    if (cap !== null && cap.size === 0) {
      throw new ForbiddenError("You don't have permission to delete this item");
    }
  }
}

export { requireUserWithRole, allowedFieldsForAction, requireDeletePermission };
