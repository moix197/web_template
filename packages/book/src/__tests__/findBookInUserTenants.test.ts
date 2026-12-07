import { describe, it, expect, vi } from "vitest";
import { findBookInUserTenants } from "../utils/findBookInUserTenants";

const TENANT_A = "64b7f0c2a1b2c3d4e5f60718";
const TENANT_B = "64b7f0c2a1b2c3d4e5f60799";

function makeBook(overrides: Record<string, unknown> = {}) {
    return { _id: "b1", tenantId: TENANT_B, status: "active", pages: [{ content: "<p>x</p>" }], ...overrides };
}

describe("findBookInUserTenants", () => {
    it("asks each tenant with its own activeTenantId until the book is found", async () => {
        const fetchBook = vi.fn(async (tid: string) => (tid === TENANT_B ? makeBook() : undefined));
        const book = await findBookInUserTenants({ tenants: [{ _id: TENANT_A }, { _id: TENANT_B }], fetchBook });
        expect(book).toEqual(expect.objectContaining({ tenantId: TENANT_B }));
        expect(fetchBook.mock.calls.map((c) => c[0])).toEqual([TENANT_A, TENANT_B]);
    });

    it("never fetches without a tenant id", async () => {
        const fetchBook = vi.fn();
        expect(await findBookInUserTenants({ tenants: [{}, { _id: undefined }], fetchBook })).toBeNull();
        expect(fetchBook).not.toHaveBeenCalled();
    });
});
