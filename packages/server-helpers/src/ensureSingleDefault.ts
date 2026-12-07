/**
 * `ensureSingleDefault` hook: before an item is saved with `isDefault: true`,
 * unset `isDefault` on the other items of the same scope. The write is always
 * pinned to the caller's server-side tenant and fails closed when the target
 * model or a scope value is missing (a dropped scope field would widen the
 * update to every default in the tenant). Server-only.
 */
import { updateManyInDb } from "@moix197/db/server";
import { getByPath } from "@moix197/helpers";
import { scopeFilterToTenant } from "@moix197/helpers/src/filterParser";
import { idToString } from "@moix197/helpers/src/objectId";
import type { ClientSession } from "mongoose";

export interface EnsureSingleDefaultHook {
    type: "ensureSingleDefault";
    /** Model key of the items to update (e.g. "filterPresets"). */
    category?: string;
    modelKey?: string;
    /** Fields that, with the tenant, identify "the same scope". */
    scopeFields?: string[];
}

interface UserContextLike {
    userTenant?: { tenantId?: unknown };
}

/** The caller's tenant from the authenticated membership (never from item values). */
function resolveServerTenantId(user: UserContextLike | undefined): string | undefined {
    const tenant = user?.userTenant?.tenantId;
    const raw =
        tenant && typeof tenant === "object" && "_id" in tenant
            ? (tenant as { _id: unknown })._id
            : tenant;
    return idToString(raw) || undefined;
}

function isMissing(value: unknown): boolean {
    return value === undefined || value === null || value === "";
}

/** Filter selecting the scope's current defaults; throws when it can't be fully resolved. */
export function buildSingleDefaultFilter(
    hook: EnsureSingleDefaultHook,
    values: Record<string, unknown>,
    user: UserContextLike | undefined,
): Record<string, unknown> {
    const scope: Record<string, unknown> = { isDefault: true };
    for (const field of hook.scopeFields ?? []) {
        if (field === "tenantId") continue; // always the server tenant, below
        const value = isMissing(values[field]) ? getByPath(user, field) : values[field];
        if (isMissing(value)) {
            throw new Error(`ensureSingleDefault: scope field "${field}" is missing`);
        }
        scope[field] = value;
    }
    return scopeFilterToTenant(scope, resolveServerTenantId(user));
}

export async function runEnsureSingleDefault({
    hook,
    values,
    user,
    models,
    session,
}: {
    hook: EnsureSingleDefaultHook;
    values: Record<string, unknown>;
    user: UserContextLike | undefined;
    models: Record<string, unknown> | undefined;
    session?: ClientSession;
}): Promise<void> {
    if (values.isDefault !== true) return;
    const modelKey = hook.modelKey || hook.category;
    if (!modelKey || !models?.[modelKey]) {
        throw new Error(`ensureSingleDefault: no model for "${modelKey ?? "(unset)"}"`);
    }
    const filter = buildSingleDefaultFilter(hook, values, user);
    await updateManyInDb({
        category: modelKey,
        filter,
        update: { isDefault: false },
        models,
        session,
    });
}
