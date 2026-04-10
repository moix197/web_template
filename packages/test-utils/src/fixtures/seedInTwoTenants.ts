import { makeTenant, type TestTenant } from "./makeTenant";

/**
 * Any factory whose overrides accept a `tenantId` field. Every domain
 * fixture in this codebase ought to satisfy this — every tenant-scoped
 * record needs a `tenantId` (CLAUDE.md invariant).
 */
export type TenantScopedFactory<T extends { tenantId?: string }> = (
    overrides?: Partial<T>,
) => T;

/**
 * Result bundle from {@link seedInTwoTenants}: two distinct tenants plus
 * one item per tenant produced by the supplied factory.
 */
export interface SeedInTwoTenantsResult<T> {
    tenantA: TestTenant;
    tenantB: TestTenant;
    itemA: T;
    itemB: T;
}

/**
 * Higher-order helper that takes any tenant-scoped factory and produces
 * one item per tenant in two isolated tenants. The point is composition
 * — `test-utils` knows nothing about invoices, drafts, jobs, etc., but
 * any future domain factory can plug straight in here.
 *
 * `itemA.tenantId === tenantA._id` and `itemB.tenantId === tenantB._id`
 * by construction. Domain-specific overrides can be passed via
 * `overridesA` / `overridesB`; the helper always wins on `tenantId`.
 *
 * @example
 *   // In packages/payments/src/__tests__/listInvoices.test.ts
 *   import { makeInvoice } from "../testing"; // domain factory
 *   const { tenantA, itemA, itemB } = seedInTwoTenants(makeInvoice);
 *   const visible = await listInvoices({ tenantId: tenantA._id });
 *   expect(visible).toContainEqual(itemA);
 *   expect(visible).not.toContainEqual(itemB);
 */
export function seedInTwoTenants<T extends { tenantId?: string }>(
    makeFn: TenantScopedFactory<T>,
    overridesA?: Partial<T>,
    overridesB?: Partial<T>,
): SeedInTwoTenantsResult<T> {
    const tenantA = makeTenant();
    const tenantB = makeTenant();

    // Spread the override last so a caller can NEVER accidentally route
    // an item into the wrong tenant — except by deliberately overriding
    // tenantId after this helper builds the object, which is on them.
    const itemA = makeFn({ ...overridesA, tenantId: tenantA._id } as Partial<T>);
    const itemB = makeFn({ ...overridesB, tenantId: tenantB._id } as Partial<T>);

    return { tenantA, tenantB, itemA, itemB };
}
