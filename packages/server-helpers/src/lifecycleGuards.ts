/**
 * Config-driven guards that routes call before destructive writes.
 */
import type { ClientSession } from "@moix197/db/server";
import type { DataRecord, HookAction } from "@moix197/helpers";
import { runConfigActions } from "../addValuesFromConfig";
import { buildUserContext } from "./routeHelpers";
import type { HookModelRegistry, HookUserTenant } from "./hookEngineTypes";
import type { HookRead } from "./tenantPinnedRead";

/** The category config's `beforeDelete` hooks (other config fields are not read). */
export type BeforeDeleteHooksConfig = {
    readonly beforeDelete?: readonly HookAction[];
    readonly [key: string]: unknown;
};

/**
 * Runs the category's `beforeDelete` hooks against the tenant-scoped item about to
 * be deleted. Throws to abort the delete. Pass the delete's transaction `session`
 * so guards that must be race-safe (last active owner) run inside it.
 */
export async function runBeforeDeleteHooks({
    cfgForCat,
    item,
    userToken,
    userTenant,
    getCb,
    models,
    session,
}: {
    cfgForCat: BeforeDeleteHooksConfig | null | undefined;
    item: DataRecord;
    userToken: unknown;
    userTenant: HookUserTenant | null | undefined;
    getCb: HookRead;
    models: HookModelRegistry | undefined;
    session?: ClientSession;
}): Promise<void> {
    const hooks = cfgForCat?.beforeDelete;
    if (!Array.isArray(hooks) || hooks.length === 0) return;
    const actions: readonly HookAction[] = hooks;
    await runConfigActions({
        config: actions,
        values: item,
        user: buildUserContext(userToken, userTenant),
        getCb,
        models,
        session,
    });
}

/**
 * Categories that must only be changed one item at a time (e.g. memberships,
 * guarded by hooks) opt out of /api/bulkUpdate with `disableBulkUpdate: true`.
 */
export function assertBulkUpdateAllowed(
    cfgForCat: { readonly disableBulkUpdate?: boolean; readonly [key: string]: unknown } | null | undefined,
    category: string,
): void {
    if (cfgForCat?.disableBulkUpdate) {
        throw new Error(`Bulk update is not allowed for ${category}.`);
    }
}
