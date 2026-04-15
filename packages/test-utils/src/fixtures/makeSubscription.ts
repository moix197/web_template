import mongoose from "mongoose";
import { deepMerge } from "./deepMerge";

/**
 * Subscription status values as defined inline in `Subscription.model.ts`.
 * Keep this list in sync with the model enum. If `@moix197/helpers` ever
 * introduces a canonical `SubscriptionStatus` type, replace this local
 * literal with the imported union.
 */
export type TestSubscriptionStatus =
    | "active"
    | "pending"
    | "payment_session_pending"
    | "pending_activation"
    | "paused"
    | "cancelled"
    | "scheduled"
    | "expired"
    | "suspended";

/**
 * Minimal subscription shape for test code.
 */
export interface TestSubscription {
    _id: string;
    tenantId: string;
    parentModel: "Tenant" | "Project";
    parent_id: string;
    ownerType: "tenant" | "user" | "customer";
    planId: string;
    planName: string;
    price: number;
    currency: "USD" | "ARS" | "EUR";
    interval: "day" | "week" | "month" | "year" | "unlimited";
    intervalCount: number;
    status: TestSubscriptionStatus;
    startAt: Date;
    cancelAt: Date | null;
    currentPeriodStart: Date;
    currentPeriodEnd: Date | null;
}

let subscriptionCounter = 0;

/**
 * Builds a valid default subscription with `status: "active"`. `tenantId`
 * and `parent_id` are both populated so tests exercising the unique-active
 * index (`tenantId + parentModel + parent_id + status`) work without extra
 * setup.
 */
export function makeSubscription(
    overrides?: Partial<TestSubscription>,
): TestSubscription {
    const n = ++subscriptionCounter;
    const now = new Date();
    const base: TestSubscription = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        parentModel: "Tenant",
        parent_id: new mongoose.Types.ObjectId().toString(),
        ownerType: "tenant",
        planId: new mongoose.Types.ObjectId().toString(),
        planName: `Test Plan ${n}`,
        price: 99,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        status: "active",
        startAt: now,
        cancelAt: null,
        currentPeriodStart: now,
        currentPeriodEnd: null,
    };
    return deepMerge(base, overrides);
}

export function __resetSubscriptionCounter(): void {
    subscriptionCounter = 0;
}
