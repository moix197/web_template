import { describe, it, expect, vi } from "vitest";
import { runAccessMirroringHook } from "../accessMirroringHooks";
import { makeFindOneQuery, makeMembershipModel } from "./modelMocks";
import type { MembershipDocument } from "../types/modelTypes";
import type { MongoFilter } from "../types/dataTypes";

const TENANT_ID = "64b000000000000000000001";
const OWNER_ID = "64b0000000000000000000aa";

function makeDoc(overrides: Record<string, unknown> = {}) {
    return { _id: "64b0000000000000000000d1", tenantId: TENANT_ID, createdBy: OWNER_ID, ...overrides };
}

function makeModels() {
    const findOne = vi.fn((_filter: MongoFilter) => makeFindOneQuery(async (): Promise<MembershipDocument | null> => null));
    return { findOne, models: { memberships: makeMembershipModel({ findOne }) } };
}

// Cold start (first-use module transforms / ts-morph project build) is CPU-bound and slows several-fold under a parallel full-suite run; assertions are unchanged, only the 5s default is too tight.
describe("runAccessMirroringHook tenant pinning", { timeout: 30_000 }, () => {
    it("writes direct memberships under the row's tenantId", async () => {
        const { findOne, models } = makeModels();

        await runAccessMirroringHook("create", makeDoc(), "projects", null, models);

        expect(findOne).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT_ID, userTenantId: OWNER_ID }));
    });

    it.each([undefined, null, ""])("skips a row whose tenantId is %j (e.g. a tenants row), writing nothing", async (tenantId) => {
        const { findOne, models } = makeModels();
        const errors = vi.spyOn(console, "error").mockImplementation(() => {});

        await runAccessMirroringHook("create", makeDoc({ tenantId }), "tenants", null, models);

        expect(findOne).not.toHaveBeenCalled();
        expect(errors).not.toHaveBeenCalled();
        errors.mockRestore();
    });
});
