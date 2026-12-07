import { vi } from "vitest";
import type {
    AuthenticatedUserTenant,
    ItemLookup,
    ItemLookupArgs,
    SessionUserRecord,
} from "../types";

export const TEST_TENANT_ID = "64b7f0c2a1b2c3d4e5f60718";
export const TEST_USER_ID = "64b7f0c2a1b2c3d4e5f60720";

/** Active `userTenants` membership, tenantId populated. */
export function makeMembership(
    overrides: Partial<AuthenticatedUserTenant> = {},
): AuthenticatedUserTenant {
    return {
        _id: "ut1",
        userId: TEST_USER_ID,
        role: "owner",
        status: "active",
        tenantId: { _id: TEST_TENANT_ID, industry: "system" },
        ...overrides,
    };
}

export function makeUser(overrides: Partial<SessionUserRecord> = {}): SessionUserRecord {
    return { _id: TEST_USER_ID, account: "member@example.com", role: "owner", ...overrides };
}

export type LookupAnswer = (
    args: ItemLookupArgs,
) => Promise<AuthenticatedUserTenant | SessionUserRecord | null>;

/**
 * A spied `checkIfItemExistsOnDb`: assert on it with `expect(lookup)` and
 * read calls with `lookedUpCategories(lookup)`.
 */
export function makeItemLookup(answer: LookupAnswer): ItemLookup {
    function lookup(args: ItemLookupArgs & { category: "userTenants" }): Promise<AuthenticatedUserTenant | null>;
    function lookup(args: ItemLookupArgs & { category: "users" }): Promise<SessionUserRecord | null>;
    function lookup(args: ItemLookupArgs): Promise<AuthenticatedUserTenant | SessionUserRecord | null> {
        return answer(args);
    }
    const db = { lookup };
    vi.spyOn(db, "lookup");
    return db.lookup;
}

/** Categories `lookup` (a `makeItemLookup` spy) was called with, in order. */
export function lookedUpCategories(lookup: ItemLookup | null | undefined): string[] {
    if (!vi.isMockFunction(lookup)) throw new Error("not a makeItemLookup spy");
    return lookup.mock.calls.map((call: unknown[]) => {
        const args = call[0];
        return typeof args === "object" && args !== null && "category" in args
            ? String(args.category)
            : "";
    });
}
