/**
 * Membership (`userTenants`) shapes. Type-only module (no runtime imports).
 *
 * Owned here rather than in `@moix197/auth` so lower-level packages (e.g.
 * `@moix197/next-server`, which `@moix197/auth` depends on) can type the
 * authenticated membership without a package cycle. `@moix197/auth`
 * re-exports them from `src/types.ts`.
 */
import type { IdLike } from "./dataTypes";
import type { LifecycleStatus, MembershipStatus } from "./statusTypes";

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
