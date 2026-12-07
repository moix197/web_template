/**
 * Post-commit `afterDelete` hooks. `deleteItem` hooks run inside the delete's
 * transaction (cascade); every other hook (e.g. `broadcastRefetch`,
 * `disconnectRealtimeUser`) runs here after commit and its collected side
 * effects are executed against the deleted item. Never throws: the delete is
 * committed, so failures are logged (see `runPostCommit`).
 */
import { runConfigActions, executeSideEffects } from "../addValuesFromConfig";
import { buildUserContext } from "./routeHelpers";
import { runPostCommit } from "./postCommit";

const IN_TRANSACTION_HOOKS = ["deleteItem"];

type BroadcastCb = (args: {
    category: string;
    itemId: string;
    item: any;
    tenantId: string;
}) => Promise<void>;

export function getPostCommitAfterDeleteHooks(cfgForCat: any): any[] {
    const hooks = cfgForCat?.afterDelete;
    if (!Array.isArray(hooks)) return [];
    return hooks.filter((hook) => hook?.type && !IN_TRANSACTION_HOOKS.includes(hook.type));
}

export async function runAfterDeleteHooks({
    cfgForCat,
    item,
    userToken,
    userTenant,
    models,
    broadcastCb,
}: {
    cfgForCat: any;
    item: Record<string, any>;
    userToken: any;
    userTenant: any;
    models: any;
    broadcastCb?: BroadcastCb;
}): Promise<void> {
    const hooks = getPostCommitAfterDeleteHooks(cfgForCat);
    if (hooks.length === 0) return;
    await runPostCommit("afterDelete hooks", () =>
        runPostCommitHooks({ hooks, item, userToken, userTenant, models, broadcastCb }),
    );
}

async function runPostCommitHooks({
    hooks,
    item,
    userToken,
    userTenant,
    models,
    broadcastCb,
}: {
    hooks: any[];
    item: Record<string, any>;
    userToken: any;
    userTenant: any;
    models: any;
    broadcastCb?: BroadcastCb;
}): Promise<void> {
    const user = buildUserContext(userToken, userTenant);
    const { sideEffects } = await runConfigActions({
        config: hooks,
        values: item,
        user,
        // The item is gone: hook reads resolve to the deleted snapshot.
        getCb: async () => item,
        models,
        broadcastCb,
    });
    if (sideEffects.length === 0) return;
    await executeSideEffects(sideEffects, { itemData: item, user, models, broadcastCb });
}
