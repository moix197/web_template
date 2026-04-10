import mongoose from "mongoose";
import { type LifecycleStatus } from "@moix197/helpers";
import { deepMerge } from "./deepMerge";

/**
 * Minimal cross-cutting shape for a tenant in test code.
 *
 * This is intentionally a small local interface — NOT a mirror of the real
 * Mongoose `Tenant` model in `apps/base-app/src/data/models/`. Keep it
 * minimal: IDs + status + the couple of fields every test needs. If a test
 * needs the full document type, cast at the call site using the app's
 * model type instead of growing this interface. See the "Drift risk"
 * section of `packages/test-utils/README.md`.
 */
export interface TestTenant {
    _id: string;
    status: LifecycleStatus;
    industry: string;
    slug: string;
}

let tenantCounter = 0;

/**
 * Builds a valid default tenant with `status: "active"`. Accepts a
 * `Partial<TestTenant>` override object that is deep-merged onto the
 * default.
 *
 * Status type comes from `@moix197/helpers` — if the `LifecycleStatus`
 * union ever drops "active", TypeScript will flag this file.
 *
 * @example
 *   const t = makeTenant();
 *   const paused = makeTenant({ status: "paused" });
 */
export function makeTenant(overrides?: Partial<TestTenant>): TestTenant {
    const n = ++tenantCounter;
    const base: TestTenant = {
        _id: new mongoose.Types.ObjectId().toString(),
        status: "active",
        industry: "weddings",
        slug: `test-tenant-${n}`,
    };
    return deepMerge(base, overrides);
}

/**
 * Test-only: reset the internal counter used to generate unique slugs.
 * Not required for correctness — only useful when a test asserts on the
 * exact slug string and wants deterministic output.
 */
export function __resetTenantCounter(): void {
    tenantCounter = 0;
}
