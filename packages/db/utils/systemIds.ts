/**
 * Platform system ids (system tenant, default FREE plan). Server-only.
 *
 * An explicitly set, non-blank `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID`
 * always wins (deployments that pin them keep working unchanged). Otherwise
 * the ids resolved from the database by the app's system bootstrap are used.
 * Blank env values count as unset: the deploy workflows write `KEY=` when a
 * secret is missing.
 *
 * The cache lives on globalThis: instrumentation and route bundles are
 * separate module instances and must see the same resolved ids.
 */
import { isObjectIdString } from "@moix197/helpers/src/objectId";

interface ResolvedSystemIds {
    tenantId?: string;
    defaultPlanId?: string;
}

const globalForSystemIds = globalThis as typeof globalThis & {
    __resolvedSystemIds?: ResolvedSystemIds;
};

function readEnvId(name: "SYSTEM_TENANT_ID" | "SYSTEM_DEFAULT_PLAN_ID"): string | undefined {
    const value = process.env[name]?.trim();
    return value ? value : undefined;
}

function assertObjectId(label: string, value: string): void {
    if (!isObjectIdString(value)) throw new Error(`Resolved system id "${label}" is not an ObjectId.`);
}

/** Caches ids resolved from the database; both are validated before anything is stored. */
export function setResolvedSystemIds({
    tenantId,
    defaultPlanId,
}: {
    tenantId: string;
    defaultPlanId?: string;
}): void {
    assertObjectId("tenantId", tenantId);
    if (defaultPlanId !== undefined) assertObjectId("defaultPlanId", defaultPlanId);
    globalForSystemIds.__resolvedSystemIds = { tenantId, defaultPlanId };
}

export function getSystemTenantId(): string | undefined {
    return readEnvId("SYSTEM_TENANT_ID") ?? globalForSystemIds.__resolvedSystemIds?.tenantId;
}

export function getSystemDefaultPlanId(): string | undefined {
    return readEnvId("SYSTEM_DEFAULT_PLAN_ID") ?? globalForSystemIds.__resolvedSystemIds?.defaultPlanId;
}

/** Test helper: forget the resolved ids. */
export function resetResolvedSystemIds(): void {
    globalForSystemIds.__resolvedSystemIds = undefined;
}
