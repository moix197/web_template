/** `atomicVersionCreate`: one raw update that raises the version, always inside the caller's workspace. */
import type { LifecycleHookAction } from "@moix197/helpers";
import { describe, expect, it, vi } from "vitest";
import { runConfigActions } from "../../addValuesFromConfig";
import { makeFakeModel } from "./testFakes";

const TENANT = "tenant_own";

const config: LifecycleHookAction[] = [
    {
        type: "atomicVersionCreate",
        triggerFields: ["status"],
        condition: { path: "status", equals: "revision" },
        category: "documents",
        modelKey: "documents",
        maxVersions: 20,
    },
];

const owner = { userTenant: { _id: "ut_1", tenantId: { _id: TENANT } } };

function run(values: Record<string, unknown>, user?: typeof owner) {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null);
    const done = runConfigActions({
        config,
        values: { _id: "doc_1", status: "revision", currentVersion: 1, tenantId: TENANT, ...values },
        changedFields: ["status"],
        ...(user && { user }),
        getCb: vi.fn(),
        models: { documents: makeFakeModel({ findOneAndUpdate }) },
    });
    return { done, findOneAndUpdate };
}

describe("atomicVersionCreate", () => {
    it("raises the version in the caller's workspace, whatever tenantId the item holds", async () => {
        const { done, findOneAndUpdate } = run({ tenantId: "tenant_other" }, owner);
        await done;

        expect(findOneAndUpdate).toHaveBeenCalledTimes(1);
        const [filter, pipeline] = findOneAndUpdate.mock.calls[0]!;
        expect(filter).toEqual({ _id: "doc_1", tenantId: TENANT });
        expect(pipeline).toHaveLength(2);
        expect(pipeline[0].$set.currentVersion).toEqual({ $add: ["$currentVersion", 1] });
        const [stored, added] = pipeline[1].$set.versions.$concatArrays;
        expect(stored).toEqual({ $ifNull: ["$versions", []] });
        // The first stage has already raised it
        expect(added).toEqual([expect.objectContaining({ version: "$currentVersion", status: "draft", createdAt: "$$NOW" })]);
    });

    it("does nothing when the condition is not met", async () => {
        const { done, findOneAndUpdate } = run({ status: "sent" }, owner);
        await done;
        expect(findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("refuses at the version limit", async () => {
        const { done, findOneAndUpdate } = run({ currentVersion: 20 }, owner);
        await expect(done).rejects.toThrow("Maximum of 20 versions reached");
        expect(findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("refuses without the caller's workspace", async () => {
        const { done, findOneAndUpdate } = run({});
        await expect(done).rejects.toThrow(/tenant is required/);
        expect(findOneAndUpdate).not.toHaveBeenCalled();
    });
});
