/**
 * The slices of the authenticated session that helpers read, derived from
 * the auth shapes owned by `@moix197/auth` (type-only import: no runtime
 * dependency, safe for the browser bundle).
 */
import type {
    AuthenticatedUserTenant,
    SessionTokenClaims,
} from "@moix197/auth/src/types";

/**
 * Membership fields read for scoping/visibility: the authenticated
 * membership (`tenantId` populated, per the `requireUserWithRole`
 * convention). Callers without a membership pass null/undefined.
 */
export type UserTenantContext = Pick<
    AuthenticatedUserTenant,
    "_id" | "role" | "tenantId"
>;

/**
 * Session token fields read by helpers (the verified system role). Helpers
 * accept the token as `unknown` (route contexts carry it untyped) and read
 * the role with `readSessionRole`.
 */
export type SessionRoleContext = Pick<SessionTokenClaims, "role">;
