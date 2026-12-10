/**
 * Deterministic cross-plan flags for the env check (see the env-check plan).
 * Plain constants, not code inspection: each one is flipped by the plan that owns it.
 */

/**
 * `true`: unset SYSTEM_TENANT_ID / SYSTEM_DEFAULT_PLAN_ID is a warning.
 * `false`: unset is silent because the first-boot bootstrap resolves them.
 * Owner: `first-boot-setup` (already merged, hence `false`). A malformed value
 * is an error either way.
 */
export const SYSTEM_IDS_REQUIRED = false;

/**
 * `true`: a secret requirement is satisfied by its own variable OR a usable
 * `APP_SECRET`. `false`: own variable only. Owner: `app-secret` (already merged).
 */
export const DERIVED_SECRETS_AVAILABLE = true;
