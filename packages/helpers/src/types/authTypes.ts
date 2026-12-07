/**
 * Session token and membership (`userTenants`) shapes. Type-only module (no
 * runtime imports).
 *
 * Owned here rather than in `@moix197/auth` so lower-level packages (e.g.
 * `@moix197/next-server`, which `@moix197/auth` depends on) can type the
 * authenticated request without a package cycle. `@moix197/auth`
 * re-exports them from `src/types.ts`.
 */
import type { IdLike } from "./dataTypes";
import type { LifecycleStatus, MembershipStatus } from "./statusTypes";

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
