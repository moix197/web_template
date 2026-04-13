/**
 * Test-only helpers for the payments package.
 *
 * Import as `@moix197/payments/testing` in test files.
 * NOT for production code — this file reads from disk and is
 * only useful inside Vitest.
 *
 * Contents:
 * 1. PayPal webhook fixture loaders
 * 2. Payment-domain factories (makePlan, makeInvoice, etc.)
 * 3. Payment scenario builders (seedTenantWithActivePlan, etc.)
 */

import { join, dirname } from "node:path";
import { readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadJsonFixture } from "@moix197/test-utils/io";
import {
    makeTenant,
    makeUserTenant,
    deepMerge,
    type TestTenant,
    type TestUserTenant,
} from "@moix197/test-utils/fixtures";
import mongoose from "mongoose";
import { type PaymentStatus } from "@moix197/helpers";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const FIXTURES_DIR = join(
    __dirname,
    "src",
    "__tests__",
    "paypal-fixtures",
);

// =============================================
// PayPal fixture loaders
// =============================================

/**
 * Load a PayPal webhook fixture by name.
 *
 * @param name  Fixture filename with or without `.json`
 *              (e.g. `"payment-capture-completed"`)
 * @returns The parsed JSON payload as `unknown`.
 */
export function loadPaypalFixture(name: string): unknown {
    return loadJsonFixture(FIXTURES_DIR, name);
}

/**
 * List all available PayPal fixture names (without `.json` extension).
 * Returns an empty array if the fixtures directory doesn't exist yet.
 */
export function listPaypalFixtures(): string[] {
    if (!existsSync(FIXTURES_DIR)) return [];

    return readdirSync(FIXTURES_DIR)
        .filter((f) => f.endsWith(".json"))
        .map((f) => f.replace(/\.json$/, ""));
}

// =============================================
// Minimal test interfaces
// Keep small: IDs + tenantId + status + essential fields only.
// Do NOT mirror the full Mongoose shape (drift risk).
// =============================================

export interface TestPlan {
    _id: string;
    tenantId: string;
    seqId: number;
    code: string;
    name: string;
    price: number;
    currency: string;
    interval: string;
    status: string;
    ownerType: string;
    targetType: string;
}

export interface TestInvoice {
    _id: string;
    tenantId: string;
    seqId: number;
    kind: "one_time" | "recurring";
    provider: "paypal" | "mercadopago";
    amountDue: number;
    currency: string;
    status: PaymentStatus;
}

export interface TestTransaction {
    _id: string;
    tenantId: string;
    transactionId: string;
    amount: number;
    currency: string;
    invoiceId: string;
    provider: "paypal" | "mercadopago";
    payerCustomerId: string;
    payerEmail: string;
    status: PaymentStatus;
}

export type SubscriptionStatus =
    | "active"
    | "pending"
    | "payment_session_pending"
    | "pending_activation"
    | "paused"
    | "cancelled"
    | "scheduled"
    | "expired";

export interface TestSubscription {
    _id: string;
    tenantId: string;
    parentModel: "Tenant" | "Project";
    ownerType: "tenant" | "user" | "customer";
    parent_id: string;
    planId: string;
    planName: string;
    price: number;
    currency: string;
    interval: string;
    billingAccountCustomerId: string;
    status: SubscriptionStatus;
}

// =============================================
// Factories
// =============================================

let planCounter = 0;
let invoiceCounter = 0;

export function makePlan(overrides?: Partial<TestPlan>): TestPlan {
    const n = ++planCounter;
    const base: TestPlan = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        seqId: n,
        code: `plan-${n}`,
        name: `Test Plan ${n}`,
        price: 29.99,
        currency: "USD",
        interval: "month",
        status: "active",
        ownerType: "tenant",
        targetType: "tenant",
    };
    return deepMerge(base, overrides);
}

export function makeInvoice(overrides?: Partial<TestInvoice>): TestInvoice {
    const n = ++invoiceCounter;
    const base: TestInvoice = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        seqId: n,
        kind: "one_time",
        provider: "paypal",
        amountDue: 29.99,
        currency: "USD",
        status: "pending",
    };
    return deepMerge(base, overrides);
}

export function makeTransaction(
    overrides?: Partial<TestTransaction>,
): TestTransaction {
    const base: TestTransaction = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        transactionId: new mongoose.Types.ObjectId().toString(),
        amount: 29.99,
        currency: "USD",
        invoiceId: new mongoose.Types.ObjectId().toString(),
        provider: "paypal",
        payerCustomerId: new mongoose.Types.ObjectId().toString(),
        payerEmail: "test@example.com",
        status: "pending",
    };
    return deepMerge(base, overrides);
}

export function makeSubscription(
    overrides?: Partial<TestSubscription>,
): TestSubscription {
    const base: TestSubscription = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        parentModel: "Tenant",
        ownerType: "tenant",
        parent_id: new mongoose.Types.ObjectId().toString(),
        planId: new mongoose.Types.ObjectId().toString(),
        planName: "Test Plan",
        price: 29.99,
        currency: "USD",
        interval: "month",
        billingAccountCustomerId: new mongoose.Types.ObjectId().toString(),
        status: "active",
    };
    return deepMerge(base, overrides);
}

/** Reset counters — useful when tests need deterministic seqId/code values. */
export function __resetPaymentCounters(): void {
    planCounter = 0;
    invoiceCounter = 0;
}

// =============================================
// Scenario builders
// =============================================

export interface TenantWithActivePlan {
    tenant: TestTenant;
    userTenant: TestUserTenant;
    plan: TestPlan;
    subscription: TestSubscription;
}

/**
 * Builds a tenant with an active plan and subscription. All IDs are
 * correctly wired: subscription.tenantId === tenant._id,
 * subscription.planId === plan._id, plan.tenantId === tenant._id.
 */
export function seedTenantWithActivePlan(
    tenantOverrides?: Partial<TestTenant>,
): TenantWithActivePlan {
    const tenant = makeTenant(tenantOverrides);
    const userTenant = makeUserTenant({ tenantId: tenant._id });
    const plan = makePlan({ tenantId: tenant._id });
    const subscription = makeSubscription({
        tenantId: tenant._id,
        planId: plan._id,
        planName: plan.name,
        price: plan.price,
        parent_id: tenant._id,
        status: "active",
    });
    return { tenant, userTenant, plan, subscription };
}

export interface TenantWithPendingInvoice {
    tenant: TestTenant;
    userTenant: TestUserTenant;
    invoice: TestInvoice;
}

/**
 * Builds a tenant with a pending invoice ready for capture.
 * invoice.tenantId === tenant._id by construction.
 */
export function seedTenantWithPendingInvoice(
    tenantOverrides?: Partial<TestTenant>,
): TenantWithPendingInvoice {
    const tenant = makeTenant(tenantOverrides);
    const userTenant = makeUserTenant({ tenantId: tenant._id });
    const invoice = makeInvoice({
        tenantId: tenant._id,
        status: "pending",
    });
    return { tenant, userTenant, invoice };
}
