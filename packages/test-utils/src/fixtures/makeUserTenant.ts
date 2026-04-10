import mongoose from "mongoose";
import { type MembershipStatus } from "@moix197/helpers";
import { deepMerge } from "./deepMerge";

/**
 * Minimal cross-cutting shape for a `userTenant` (tenant membership) in
 * test code.
 *
 * This is NOT a mirror of the real Mongoose `UserTenant` model — it is
 * deliberately small. IDs + `tenantId` + status + role only. If a test
 * needs the full membership document type, cast at the call site with
 * the app's model type. Do not grow this interface to keep up with model
 * changes; that is how fixture drift starts.
 *
 * Note: the `userId` field refers to the system-level user (`users`
 * collection), while `_id` is this membership record's own ID. Mixing
 * the two up causes the data-scoping bugs CLAUDE.md §3 warns about.
 */
export interface TestUserTenant {
    _id: string;
    tenantId: string;
    userId: string;
    role: string;
    status: MembershipStatus;
}

let userTenantCounter = 0;

/**
 * Builds a valid default userTenant (membership) with the owner role and
 * `status: "active"`. Accepts a `Partial<TestUserTenant>` override object
 * that is deep-merged onto the default.
 *
 * `tenantId` is always populated by default (CLAUDE.md invariant —
 * every tenant-scoped record needs it). Pass `{ tenantId }` in overrides
 * to link this membership to a specific tenant fixture.
 *
 * Status type comes from `@moix197/helpers` — if the `MembershipStatus`
 * union ever drops "active", TypeScript will flag this file.
 *
 * @example
 *   const tenant = makeTenant();
 *   const owner = makeUserTenant({ tenantId: tenant._id });
 */
export function makeUserTenant(
    overrides?: Partial<TestUserTenant>,
): TestUserTenant {
    userTenantCounter += 1;
    const base: TestUserTenant = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        userId: new mongoose.Types.ObjectId().toString(),
        role: "owner",
        status: "active",
    };
    return deepMerge(base, overrides);
}

/**
 * Test-only: reset the internal counter. Currently unused by default
 * output but kept symmetric with `makeTenant` so future counter-based
 * fields (e.g. deterministic display name) can be reset uniformly.
 */
export function __resetUserTenantCounter(): void {
    userTenantCounter = 0;
}
