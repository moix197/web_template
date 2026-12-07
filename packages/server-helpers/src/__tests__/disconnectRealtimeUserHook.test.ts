import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ disconnectRealtimeUser: vi.fn(async () => true) }));

vi.mock("@moix197/helpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/helpers")>()),
    disconnectRealtimeUser: m.disconnectRealtimeUser,
}));

import { runConfigActions, executeSideEffects } from "../../addValuesFromConfig";
import type { HookActionOfType } from "@moix197/helpers";
import type { HookSideEffect, HookUserTenant } from "../hookEngineTypes";
import type { HookRead } from "../tenantPinnedRead";
import { untrusted } from "./testFakes";
import { runAfterDeleteHooks, getPostCommitAfterDeleteHooks, type AfterDeleteHooksConfig } from "../afterDeleteHooks";

const TENANT_ID = "64b000000000000000000001";
const USER_ID = "64b0000000000000000000a1";
const MEMBER_ID = "64b0000000000000000000b1";

function makeMembership(overrides: Record<string, unknown> = {}) {
    return { _id: MEMBER_ID, tenantId: TENANT_ID, userId: USER_ID, role: "editor", status: "active", ...overrides };
}

function makeActor(): HookUserTenant {
    return { _id: "64b0000000000000000000c1", tenantId: TENANT_ID, userId: USER_ID, role: "owner", status: "active" };
}

const MEMBER_HOOK: HookActionOfType<"disconnectRealtimeUser"> = { type: "disconnectRealtimeUser", by: "userTenantId", field: "_id", triggerFields: ["role", "status"] };

describe("disconnectRealtimeUser hook", () => {
    beforeEach(() => vi.clearAllMocks());

    it("is collected as a post-commit side effect, not executed during the hook pass", async () => {
        const { sideEffects } = await runConfigActions({
            config: [MEMBER_HOOK],
            values: makeMembership({ status: "banned" }),
            changedFields: ["status"],
            getCb: vi.fn<HookRead>(),
            models: {},
        });

        expect(m.disconnectRealtimeUser).not.toHaveBeenCalled();
        expect(sideEffects).toEqual([{ type: "disconnectRealtimeUser", by: "userTenantId", field: "_id" }]);
    });

    it("skips when neither role nor status changed", async () => {
        const { sideEffects } = await runConfigActions({
            config: [MEMBER_HOOK],
            values: makeMembership(),
            changedFields: ["display"],
            getCb: vi.fn<HookRead>(),
            models: {},
        });
        expect(sideEffects).toEqual([]);
    });

    it("disconnects the membership's sockets after commit", async () => {
        await executeSideEffects([{ type: "disconnectRealtimeUser", by: "userTenantId", field: "_id" }], {
            itemData: makeMembership({ role: "viewer" }),
            models: {},
        });
        expect(m.disconnectRealtimeUser).toHaveBeenCalledWith({ userTenantId: MEMBER_ID });
    });

    it("disconnects every socket of a banned user by userId", async () => {
        await executeSideEffects([{ type: "disconnectRealtimeUser", by: "userId", field: "_id" }], {
            itemData: { _id: USER_ID, role: "banned" },
            models: {},
        });
        expect(m.disconnectRealtimeUser).toHaveBeenCalledWith({ userId: USER_ID });
    });

    it("ignores an unknown target kind", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        // Deliberately invalid target kind: exercises the runtime guard.
        const unknownTarget = untrusted<HookSideEffect>({ type: "disconnectRealtimeUser", by: "account", field: "_id" });
        await executeSideEffects([unknownTarget], {
            itemData: makeMembership(),
            models: {},
        });
        expect(m.disconnectRealtimeUser).not.toHaveBeenCalled();
    });

    // Finding: a deleted tenant's members kept receiving tenant:<id> broadcasts.
    it("disconnects every socket of a deleted tenant by tenantId", async () => {
        await executeSideEffects([{ type: "disconnectRealtimeUser", by: "tenantId", field: "_id" }], {
            itemData: { _id: TENANT_ID, name: "Acme", status: "active" },
            models: {},
        });
        expect(m.disconnectRealtimeUser).toHaveBeenCalledWith({ tenantId: TENANT_ID });
    });
});

describe("runAfterDeleteHooks", () => {
    beforeEach(() => vi.clearAllMocks());

    it("leaves in-transaction deleteItem hooks out of the post-commit pass", () => {
        const cfg: AfterDeleteHooksConfig = { afterDelete: [{ type: "deleteItem", category: "x", filter: {} }, { type: "disconnectRealtimeUser", by: "userTenantId" }] };
        expect(getPostCommitAfterDeleteHooks(cfg)).toEqual([{ type: "disconnectRealtimeUser", by: "userTenantId" }]);
        expect(getPostCommitAfterDeleteHooks({})).toEqual([]);
    });

    it("disconnects a removed member's sockets", async () => {
        await runAfterDeleteHooks({
            cfgForCat: { afterDelete: [{ type: "disconnectRealtimeUser", by: "userTenantId", field: "_id" }] },
            item: makeMembership(),
            userToken: { id: USER_ID },
            userTenant: makeActor(),
            models: {},
        });
        expect(m.disconnectRealtimeUser).toHaveBeenCalledWith({ userTenantId: MEMBER_ID });
    });

    it("does nothing for configs with only cascade deletes", async () => {
        await runAfterDeleteHooks({
            cfgForCat: { afterDelete: [{ type: "deleteItem", category: "relationships", filter: {} }] },
            item: makeMembership(),
            userToken: {},
            userTenant: null,
            models: {},
        });
        expect(m.disconnectRealtimeUser).not.toHaveBeenCalled();
    });
});
