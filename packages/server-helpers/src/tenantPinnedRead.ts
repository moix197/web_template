/**
 * Lookups that lifecycle hooks run by ids taken from item values (fromDbValues,
 * preventDuplicateCreate, validateStatusTransition, field-list hooks, ...).
 * Wrapping the hook engine's `getCb` pins every read of a tenant-scoped model
 * to the server tenant, so a client-chosen id can never pull another tenant's
 * document into the item. Server-only.
 */
import { isTenantScopedModel } from "@moix197/db/server";
import { scopeFilterToTenant } from "@moix197/helpers/src/filterParser";

export interface HookReadArgs {
    category: unknown;
    data?: unknown;
    models?: Record<string, unknown>;
    modelKey?: string;
    [key: string]: unknown;
}

export type HookRead =(args: HookReadArgs) => Promise<unknown>;

function toFilter(data: unknown): Record<string, unknown> {
    if (typeof data === "string") return JSON.parse(data) as Record<string, unknown>;
    return data && typeof data === "object" ? { ...(data as Record<string, unknown>) } : {};
}

/**
 * `read` with the server tenant ANDed into the filter (server tenant wins over
 * any `tenantId` in the hook's data) for tenant-scoped models. Models without a
 * `tenantId` path (tenants, users, ...) are read as-is.
 */
export function buildTenantPinnedRead(
    read: (args: never) => Promise<unknown>,
    tenantId: string,
): HookRead {
    const run = read as unknown as HookRead;
    return (args) => {
        const key = args.modelKey || (typeof args.category === "string" ? args.category : "");
        if (!isTenantScopedModel(args.models?.[key])) return run(args);
        return run({ ...args, data: scopeFilterToTenant(toFilter(args.data), tenantId) });
    };
}
