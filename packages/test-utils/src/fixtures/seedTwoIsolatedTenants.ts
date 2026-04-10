import { makeTenant, type TestTenant } from "./makeTenant";
import { makeUserTenant, type TestUserTenant } from "./makeUserTenant";

/**
 * The four-record bundle returned by {@link seedTwoIsolatedTenants}: two
 * tenants and the owner membership for each.
 */
export interface TwoIsolatedTenants {
    tenantA: TestTenant;
    tenantB: TestTenant;
    userTenantA: TestUserTenant;
    userTenantB: TestUserTenant;
}

/**
 * Builds two completely independent tenants and an owner membership in
 * each. Used by tenant-isolation tests that need to prove a query in
 * tenant A cannot leak data from tenant B (and vice versa).
 *
 * The returned objects are plain JS — nothing is persisted. Pass them to
 * `addItemToDb` (or `Model.create` in integration tests) when you need
 * them in the database.
 *
 * `userTenantA.tenantId === tenantA._id` and `userTenantB.tenantId ===
 * tenantB._id` by construction. The two tenants share no fields.
 *
 * @example
 *   const { tenantA, tenantB, userTenantA } = seedTwoIsolatedTenants();
 *   await addItemToDb({ category: "tenants", data: tenantA, models });
 *   await addItemToDb({ category: "tenants", data: tenantB, models });
 *   const visible = await listInvoices({ tenantId: tenantA._id });
 *   expect(visible.every(i => i.tenantId === tenantA._id)).toBe(true);
 */
export function seedTwoIsolatedTenants(
    overridesA?: Partial<TestTenant>,
    overridesB?: Partial<TestTenant>,
): TwoIsolatedTenants {
    const tenantA = makeTenant(overridesA);
    const tenantB = makeTenant(overridesB);

    return {
        tenantA,
        tenantB,
        userTenantA: makeUserTenant({ tenantId: tenantA._id }),
        userTenantB: makeUserTenant({ tenantId: tenantB._id }),
    };
}
