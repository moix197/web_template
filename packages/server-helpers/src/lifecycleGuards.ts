/**
 * Config-driven guards that routes call before destructive writes.
 */
import { runConfigActions } from "../addValuesFromConfig";
import { buildUserContext } from "./routeHelpers";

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
    cfgForCat: any;
    item: any;
    userToken: any;
    userTenant: any;
    getCb: (args: any) => Promise<any>;
    models: any;
    session?: any;
}): Promise<void> {
    const hooks = cfgForCat?.beforeDelete;
    if (!Array.isArray(hooks) || hooks.length === 0) return;
    await runConfigActions({
        config: hooks,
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
export function assertBulkUpdateAllowed(cfgForCat: any, category: string): void {
    if (cfgForCat?.disableBulkUpdate) {
        throw new Error(`Bulk update is not allowed for ${category}.`);
    }
}
