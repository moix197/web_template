/**
 * Returns true when the category config explicitly opts out of requiring
 * an active tenant (bootstrap categories: tenants, users, userTenants).
 *
 * The predicate is intentionally strict: only `requiresActiveTenant === false`
 * returns true. Every other input shape — undefined cfg, null cfg, absent key,
 * `requiresActiveTenant: true`, `requiresActiveTenant: null` — returns false,
 * meaning "this category needs an active tenant" (the safe default).
 *
 * Safe to import in both server and client code. Zero backend-only imports.
 *
 * Input → return value:
 *   undefined cfg                    → false (needs tenant)
 *   null cfg                         → false (needs tenant)
 *   cfg without requiresActiveTenant → false (needs tenant, absent = default)
 *   requiresActiveTenant: true       → false (needs tenant)
 *   requiresActiveTenant: null       → false (needs tenant, null !== false)
 *   requiresActiveTenant: false      → true  (can create without tenant)
 */
export const canCreateWithoutActiveTenant = (
  cfg?: { requiresActiveTenant?: boolean | null } | null,
): boolean => cfg?.requiresActiveTenant === false;
