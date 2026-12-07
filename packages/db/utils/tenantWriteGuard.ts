/**
 * Guard rail for writes by id: a model whose schema has a `tenantId` path
 * should be written with `tenantId` in the filter. Warns outside production;
 * throws only when DB_STRICT_TENANT_WRITES=true (opt-in, so existing callers
 * that scope by a prior tenant-filtered read keep working).
 */

/** True when the model's schema has a `tenantId` path (its rows belong to a tenant). */
export function isTenantScopedModel(model: any): boolean {
    return typeof model?.schema?.path === "function"
        ? Boolean(model.schema.path("tenantId"))
        : false;
}

function hasTenantFilter(filter: any): boolean {
    return filter != null && filter.tenantId != null;
}

const warned = new Set<string>();

/** Warns once per operation+category per process to keep dev logs readable. */
export function checkTenantScopedWrite(
    model: any,
    filter: any,
    operation: string,
    category: string,
): void {
    if (!isTenantScopedModel(model) || hasTenantFilter(filter)) return;
    const message = `[db] ${operation}("${category}") on a tenant-scoped model without tenantId in the filter`;
    if (process.env.DB_STRICT_TENANT_WRITES === "true") {
        throw new Error(message);
    }
    const key = `${operation}:${category}`;
    if (process.env.NODE_ENV === "production" || warned.has(key)) return;
    warned.add(key);
    console.warn(message);
}

/** Test-only: reset the once-per-key warning log. */
export function resetTenantWriteWarnings(): void {
    warned.clear();
}
