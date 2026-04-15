// Fixture factories + generic scenario primitives.
//
// Phase 3: factories (makeTenant, makeUserTenant)
// Phase 5: generic scenario primitives (seedTwoIsolatedTenants, seedInTwoTenants)
export {
    makeTenant,
    __resetTenantCounter,
    type TestTenant,
} from "./makeTenant";
export {
    makeUserTenant,
    __resetUserTenantCounter,
    type TestUserTenant,
} from "./makeUserTenant";
export { deepMerge } from "./deepMerge";
export {
    seedTwoIsolatedTenants,
    type TwoIsolatedTenants,
} from "./seedTwoIsolatedTenants";
export {
    seedInTwoTenants,
    type SeedInTwoTenantsResult,
    type TenantScopedFactory,
} from "./seedInTwoTenants";
export { makePlan, __resetPlanCounter, type TestPlan } from "./makePlan";
export {
    makeInvoice,
    __resetInvoiceCounter,
    type TestInvoice,
} from "./makeInvoice";
export {
    makeTransaction,
    __resetTransactionCounter,
    type TestTransaction,
} from "./makeTransaction";
export {
    makeSubscription,
    __resetSubscriptionCounter,
    type TestSubscription,
    type TestSubscriptionStatus,
} from "./makeSubscription";
