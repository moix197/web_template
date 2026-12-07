import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
    runConfigActions: vi.fn(),
    executeSideEffects: vi.fn(async () => undefined),
    secureBroadcast: vi.fn(async () => undefined),
}));

vi.mock("../../addValuesFromConfig", () => ({
    runConfigActions: m.runConfigActions,
    executeSideEffects: m.executeSideEffects,
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: m.secureBroadcast }));

import { runPostCommit } from "../postCommit";
import { runAfterDeleteHooks } from "../afterDeleteHooks";
import { broadcastItemEvent } from "../routeHelpers";

const TENANT_ID = "64b000000000000000000001";
const ITEM_ID = "64b0000000000000000000c1";

function makeDeletedItem(overrides: Record<string, unknown> = {}) {
    return { _id: ITEM_ID, tenantId: TENANT_ID, status: "active", ...overrides };
}

function makeUserTenant() {
    return { _id: "64b0000000000000000000b1", role: "owner", tenantId: { _id: TENANT_ID } };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runPostCommit", () => {
    it("returns the result of a successful side effect", async () => {
        await expect(runPostCommit("ok", async () => 42)).resolves.toBe(42);
    });

    it("logs and swallows a failure", async () => {
        await expect(runPostCommit("boom", async () => { throw new Error("down"); })).resolves.toBeUndefined();
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining("boom"), expect.any(Error));
    });
});

describe("runAfterDeleteHooks after commit", () => {
    // Regression: a throwing post-commit hook turned a committed delete into a 500.
    it("does not throw when a hook fails", async () => {
        m.runConfigActions.mockRejectedValueOnce(new Error("hook exploded"));

        await expect(
            runAfterDeleteHooks({
                cfgForCat: { afterDelete: [{ type: "disconnectRealtimeUser", by: "tenantId", field: "_id" }] },
                item: makeDeletedItem(),
                userToken: { id: "u1" },
                userTenant: makeUserTenant(),
                models: {},
            }),
        ).resolves.toBeUndefined();
        expect(m.executeSideEffects).not.toHaveBeenCalled();
        expect(console.error).toHaveBeenCalled();
    });

    it("still executes collected side effects on success", async () => {
        m.runConfigActions.mockResolvedValueOnce({ sideEffects: [{ type: "disconnectRealtimeUser" }] });

        await runAfterDeleteHooks({
            cfgForCat: { afterDelete: [{ type: "disconnectRealtimeUser", by: "tenantId", field: "_id" }] },
            item: makeDeletedItem(),
            userToken: { id: "u1" },
            userTenant: makeUserTenant(),
            models: {},
        });

        expect(m.executeSideEffects).toHaveBeenCalledWith(
            [{ type: "disconnectRealtimeUser" }],
            expect.objectContaining({ itemData: expect.objectContaining({ _id: ITEM_ID }) }),
        );
    });
});

describe("broadcastItemEvent after commit", () => {
    // Regression: an unreachable realtime server (fetch rejects) failed the committed write.
    it("does not throw when the broadcast fails", async () => {
        m.secureBroadcast.mockRejectedValueOnce(new TypeError("fetch failed"));

        await expect(
            broadcastItemEvent({
                event: "category:itemDeleted",
                category: "tasks",
                itemId: ITEM_ID,
                tenantId: TENANT_ID,
                cfgForCat: {},
                item: makeDeletedItem(),
            }),
        ).resolves.toBeUndefined();
        expect(m.secureBroadcast).toHaveBeenCalledTimes(1);
    });
});
