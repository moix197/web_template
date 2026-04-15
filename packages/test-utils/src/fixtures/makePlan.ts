import mongoose from "mongoose";
import { type LifecycleStatus } from "@moix197/helpers";
import { deepMerge } from "./deepMerge";

/**
 * Minimal plan shape for test code. Mirrors the fields most payment tests
 * assert on — not a full copy of `Plans.model.ts`. Cast at the call site
 * if a test needs the full document type.
 */
export interface TestPlan {
    _id: string;
    tenantId: string;
    code: string;
    name: string;
    price: number;
    currency: string;
    interval: "once" | "unit" | "hour" | "month" | "year" | "unlimited";
    intervalCount: number;
    status: LifecycleStatus;
    ownerType: "system" | "tenant";
    targetType: "tenant" | "user" | "customer";
}

let planCounter = 0;

/**
 * Builds a valid default plan with `status: "active"`. `tenantId` is
 * always populated (CLAUDE.md invariant — every tenant-scoped record
 * needs it).
 */
export function makePlan(overrides?: Partial<TestPlan>): TestPlan {
    const n = ++planCounter;
    const base: TestPlan = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        code: `TEST_PLAN_${n}`,
        name: `Test Plan ${n}`,
        price: 99,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        status: "active",
        ownerType: "tenant",
        targetType: "tenant",
    };
    return deepMerge(base, overrides);
}

export function __resetPlanCounter(): void {
    planCounter = 0;
}
