/**
 * Lookups that lifecycle hooks run by ids taken from item values (fromDbValues,
 * preventDuplicateCreate, validateStatusTransition, field-list hooks, ...).
 * Wrapping the hook engine's `getCb` pins every read of a tenant-scoped model
 * to the server tenant, so a client-chosen id can never pull another tenant's
 * document into the item. Server-only.
 */
import { isTenantScopedModel, type ClientSession, type ReadFilterInput } from "@moix197/db/server";
import { scopeFilterToTenant } from "@moix197/helpers/src/filterParser";

/** A hook lookup (`getDataFromDb` / `checkIfItemExistsOnDb` arguments the engine passes). */
export interface HookReadArgs {
    category: string;
    data?: ReadFilterInput;
    models?: Readonly<Record<string, unknown>>;
    modelKey?: string;
    skipNotFound?: boolean;
    session?: ClientSession | null;
}

export type HookRead = (args: HookReadArgs) => Promise<unknown>;

/**
 * `getCb` as callers hand it in. Method syntax: parameters are checked
 * bivariantly, so a db read typed for its own registry / query shape
 * (e.g. email-integrations' `GetDataFromDbFn`) is accepted, as with the
 * queue's `JobProcessor`. Assignable to `HookRead` without a cast.
 */
export type HookReadInput = {
    read(args: HookReadArgs): Promise<unknown>;
}["read"];

function toFilter(data: unknown): Record<string, unknown> {
    // Unchecked: a JSON-string filter comes from a hook; scopeFilterToTenant only spreads it.
    if (typeof data === "string") return JSON.parse(data) as Record<string, unknown>;
    return data && typeof data === "object" ? { ...data } : {};
}

/**
 * `read` with the server tenant ANDed into the filter (server tenant wins over
 * any `tenantId` in the hook's data) for tenant-scoped models. Models without a
 * `tenantId` path (tenants, users, ...) are read as-is.
 */
export function buildTenantPinnedRead(
    read: HookReadInput,
    tenantId: string,
): HookRead {
    const run: HookRead = read;
    return (args) => {
        const key = args.modelKey || (typeof args.category === "string" ? args.category : "");
        if (!isTenantScopedModel(args.models?.[key])) return run(args);
        return run({ ...args, data: scopeFilterToTenant(toFilter(args.data), tenantId) });
    };
}
