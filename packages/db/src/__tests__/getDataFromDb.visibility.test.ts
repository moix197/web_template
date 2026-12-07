/**
 * Regression: a visibility-builder failure must fail closed. Previously the
 * error was logged and the query ran without the visibility filter (related
 * scope) or with a looser fallback (membership scope).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({})),
}));

const buildRelated = vi.fn();
const buildMembership = vi.fn();
vi.mock("@moix197/helpers/src/visibilitySystem", () => ({
    buildRelatedItemVisibilityQuery: (...args: any[]) => buildRelated(...args),
    buildMembershipBasedVisibilityQuery: (...args: any[]) =>
        buildMembership(...args),
    // The old code fell back to this looser query; it must not be used.
    buildVisibilityQuery: vi.fn(() => ({ $or: [{ createdBy: "x" }] })),
}));

import { getDataFromDb } from "../../server/crud";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const USER_TENANT = "64b7f0c2a1b2c3d4e5f60719";

function makeContext() {
    return {
        userId: USER_TENANT,
        tenantId: TENANT,
        userRole: "member",
        isTenantOwner: false,
    } as any;
}

function makeModel() {
    const chain: any = {};
    chain.sort = vi.fn(() => chain);
    chain.select = vi.fn(() => chain);
    chain.populate = vi.fn(() => chain);
    chain.skip = vi.fn(() => chain);
    chain.limit = vi.fn(() => chain);
    chain.lean = vi.fn().mockResolvedValue([]);
    return { find: vi.fn(() => chain), chain };
}

const visibilityConfig = { rules: {} } as any;

describe("getDataFromDb visibility fails closed", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    it("related scope: throws and never queries when the builder throws", async () => {
        buildRelated.mockRejectedValue(new Error("memberships down"));
        const comments = makeModel();
        await expect(
            getDataFromDb({
                category: "comments",
                data: { status: "active" },
                models: { comments },
                visibilityContext: makeContext(),
                categoryConfig: { data: { scope: "related" } },
            }),
        ).rejects.toThrow();
        expect(comments.find).not.toHaveBeenCalled();
    });

    it("membership scope: throws and never queries when the builder throws", async () => {
        buildMembership.mockRejectedValue(new Error("memberships down"));
        const tasks = makeModel();
        await expect(
            getDataFromDb({
                category: "tasks",
                data: { status: "active" },
                models: { tasks },
                visibilityContext: makeContext(),
                visibilityConfig,
            }),
        ).rejects.toThrow();
        expect(tasks.find).not.toHaveBeenCalled();
    });

    it("related scope: ANDs the visibility filter with the caller filter", async () => {
        const visibility = { $or: [{ scope: "tasks", scopeId: { $in: [] } }] };
        buildRelated.mockResolvedValue(visibility);
        const comments = makeModel();
        await getDataFromDb({
            category: "comments",
            data: { status: "active" },
            models: { comments },
            visibilityContext: makeContext(),
            categoryConfig: { data: { scope: "related" } },
        });
        expect(comments.find).toHaveBeenCalledWith({
            $and: [{ status: "active" }, visibility],
        });
    });

    it("membership scope: uses the visibility filter alone when there is no caller filter", async () => {
        const visibility = { _id: { $in: [] } };
        buildMembership.mockResolvedValue(visibility);
        const tasks = makeModel();
        await getDataFromDb({
            category: "tasks",
            data: undefined,
            models: { tasks },
            visibilityContext: makeContext(),
            visibilityConfig,
        });
        expect(tasks.find).toHaveBeenCalledWith(visibility);
    });

    it("skips visibility when no context is given", async () => {
        const tasks = makeModel();
        await getDataFromDb({
            category: "tasks",
            data: { status: "active" },
            models: { tasks },
            visibilityConfig,
        });
        expect(buildMembership).not.toHaveBeenCalled();
        expect(tasks.find).toHaveBeenCalledWith({ status: "active" });
    });
});
