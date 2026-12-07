/**
 * Auth shapes shared across the monorepo: session token claims, the
 * authenticated membership returned by `requireUserWithRole`, and the role
 * registry. Type-only module (no runtime imports), so client code and
 * `@moix197/helpers` can import it without pulling server code.
 */
import type { IdLike } from "@moix197/helpers/src/types/dataTypes";
import type {
    LifecycleStatus,
    MembershipStatus,
} from "@moix197/helpers/src/types/statusTypes";

// ---------------------------------------------------------------------------
// Session / JWT
// ---------------------------------------------------------------------------

/**
 * Custom claims the `jwt` callback writes into the Auth.js token (see
 * buildAuthOptions). `id` is the `users._id`; `role` is the system role
 * (`users.role`), refreshed every AUTH_ROLE_REFRESH_SECONDS.
 */
export interface SessionTokenClaims {
    id?: string;
    role?: string | null;
    /** `users.account` as stored (a string; legacy rows are typed unknown upstream). */
    account?: unknown;
    email?: string | null;
    name?: string | null;
    image?: string | null;
    /** ms epoch of the last `users.role` re-read. */
    roleCheckedAt?: number;
}

/**
 * Token after `verifySessionUser`: `id` is a verified ObjectId string of an
 * existing user, and `role` is replaced by the CURRENT `users.role` (null
 * when the user has none).
 */
export type VerifiedSessionUser<TToken extends object = SessionTokenClaims> =
    TToken & { id: string; role: string | null };

/** `session.user` as exposed to the client by the `session` callback. */
export interface SessionUser {
    id?: string;
    role?: string | null;
    account?: unknown;
    email?: string | null;
    name?: string | null;
    image?: string | null;
}

// ---------------------------------------------------------------------------
// Membership (userTenants)
// ---------------------------------------------------------------------------

/**
 * `tenants` document populated into `userTenant.tenantId`. Read via
 * `.lean()`, so schema defaults are not applied: only `_id` and `industry`
 * (required in the schema) are guaranteed.
 */
export interface PopulatedTenant {
    _id: IdLike;
    industry: string;
    name?: string;
    slug?: string;
    status?: LifecycleStatus;
    isSystem?: boolean;
    language?: string | null;
    timezone?: string;
}

/** A `userTenants` document as stored (tenantId not populated). */
export interface UserTenantRecord {
    _id: IdLike;
    userId: IdLike;
    tenantId: IdLike;
    role: string;
    status?: MembershipStatus;
    display?: { name?: string; email?: string; phone?: string };
}

/**
 * The membership `requireUserWithRole` returns: always looked up with
 * `status: "active"` and (by convention) `populate: { path: "tenantId" }`,
 * so `tenantId` is the tenant document.
 */
export interface AuthenticatedUserTenant extends Omit<UserTenantRecord, "tenantId"> {
    tenantId: PopulatedTenant;
}

// ---------------------------------------------------------------------------
// RBAC registry
// ---------------------------------------------------------------------------

export type PermissionAction = "create" | "read" | "update" | "delete";

/**
 * A permission string. Category level: `${category}:${action}` (or `:*`);
 * field level: `${category}.fields:${field}:${action}`; `"*"` grants all.
 */
export type Permission = string;

/** Category-level permission as built by the guards. */
export type CategoryPermission = `${string}:${PermissionAction | "*"}`;

/** Field whitelist: a flat list (`["*"]` = all) or keyed by parent scope. */
export type FieldList = string[] | Record<string, string[]>;

export type FieldActions = Partial<Record<PermissionAction, FieldList>>;

/** category -> per-action whitelists of field names. */
export type FieldPermissions = Record<string, FieldActions>;

export interface RoleTemplate {
    /** Stored in `userTenants.role`. */
    key: string;
    /** UI label for this industry (not read by auth). */
    label?: string;
    inherits?: string[];
    permissions: Permission[];
    fieldPermissions?: FieldPermissions;
    /** Categories where the role sees ALL items (`["*"]` = all). */
    globalVisibility?: string[];
    /** Hierarchy rank (higher = more privileged); see server-helpers membershipGuard. */
    rank?: number;
}

/** role key -> template, for one industry. */
export type IndustryRoles = Record<string, RoleTemplate>;

/** industry -> roles. */
export type IndustryRoleRegistry = Record<string, IndustryRoles>;

// ---------------------------------------------------------------------------
// Category config (auth-relevant slice)
// ---------------------------------------------------------------------------

/** Role allow-lists per action, e.g. `access.tenant.read: ["owner"]`. */
export type ActionRoleLists = Partial<Record<PermissionAction, readonly string[]>>;

/** A form field as the guards read it. */
export interface GuardFormField {
    name: string;
    access?: Record<string, readonly string[] | undefined>;
}

/** The parts of a category config the auth guards read. */
export interface CategoryAccessConfig {
    access?: {
        system?: ActionRoleLists;
        tenant?: ActionRoleLists;
        [key: string]: unknown;
    };
    skipRoleCheckForCreate?: boolean;
    data?: { scope?: string; [key: string]: unknown };
    forms?: {
        update?: {
            hasSepareteActivationToggle?: boolean;
            activationAccess?: { update?: readonly string[] };
            [key: string]: unknown;
        };
        [key: string]: unknown;
    };
}

// ---------------------------------------------------------------------------
// DB lookup (injected `checkIfItemExistsOnDb`)
// ---------------------------------------------------------------------------

/** Mongoose `populate` option as callers pass it. */
export type PopulateOption =
    | string
    | { path: string; select?: string }
    | Array<string | { path: string; select?: string }>;

/**
 * Model registry auth only FORWARDS to the injected lookup (never calls a
 * model itself), so it stays opaque here. The app's `basicModels` (and a
 * helpers `ModelRegistry`) satisfies it.
 */
export type ForwardedModels = Record<string, unknown>;

export interface ItemLookupArgs {
    category: string;
    models: ForwardedModels | undefined;
    data: Record<string, unknown>;
    populate?: PopulateOption;
    skipNotFound?: boolean;
}

/** `users` document fields the session checks read. */
export interface SessionUserRecord {
    _id: IdLike;
    role?: string | null;
    account?: string;
    name?: string;
    image?: string;
}

/**
 * The db helper `checkIfItemExistsOnDb` (single lean document or null;
 * throws when missing unless `skipNotFound`), typed by the categories auth
 * reads. `userTenants` is always looked up with `populate: { path: "tenantId" }`.
 */
export interface ItemLookup {
    (args: ItemLookupArgs & { category: "userTenants" }): Promise<AuthenticatedUserTenant | null>;
    (args: ItemLookupArgs & { category: "users" }): Promise<SessionUserRecord | null>;
}
