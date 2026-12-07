/**
 * Post-commit `afterDelete` hooks. `deleteItem` hooks run inside the delete's
 * transaction (cascade); every other hook (e.g. `broadcastRefetch`,
 * `disconnectRealtimeUser`) runs here after commit and its collected side
 * effects are executed against the deleted item. Never throws: the delete is
 * committed, so failures are logged (see `runPostCommit`).
 */
import type { DataRecord, HookAction } from "@moix197/helpers";
import { runConfigActions, executeSideEffects } from "../addValuesFromConfig";
import { buildUserContext } from "./routeHelpers";
import { runPostCommit } from "./postCommit";
import type { HookBroadcast, HookModelRegistry, HookUserTenant } from "./hookEngineTypes";

const IN_TRANSACTION_HOOKS: readonly string[] = ["deleteItem"];

/** The category config's `afterDelete` hooks (other config fields are not read). */
export type AfterDeleteHooksConfig = {
    readonly afterDelete?: readonly HookAction[];
    readonly [key: string]: unknown;
};

export function getPostCommitAfterDeleteHooks(
    cfgForCat: AfterDeleteHooksConfig | null | undefined,
): HookAction[] {
    const hooks = cfgForCat?.afterDelete;
    if (!Array.isArray(hooks)) return [];
    const actions: readonly HookAction[] = hooks;
    return actions.filter((hook) => hook?.type && !IN_TRANSACTION_HOOKS.includes(hook.type));
}

export async function runAfterDeleteHooks({
    cfgForCat,
    item,
    userToken,
    userTenant,
    models,
    broadcastCb,
}: {
    cfgForCat: AfterDeleteHooksConfig | null | undefined;
    item: DataRecord;
    userToken: unknown;
    userTenant: HookUserTenant | null | undefined;
    models: HookModelRegistry | undefined;
    broadcastCb?: HookBroadcast;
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
    hooks: readonly HookAction[];
    item: DataRecord;
    userToken: unknown;
    userTenant: HookUserTenant | null | undefined;
    models: HookModelRegistry | undefined;
    broadcastCb?: HookBroadcast;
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
