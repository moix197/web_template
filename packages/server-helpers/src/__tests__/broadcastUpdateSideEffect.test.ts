import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
    checkIfItemExistsOnDb: vi.fn<(args: { data: Record<string, unknown> }) => Promise<unknown>>(async () => null),
}));

vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    checkIfItemExistsOnDb: m.checkIfItemExistsOnDb,
    isTenantScopedModel: () => true,
}));

import { executeSideEffects } from "../../addValuesFromConfig";

// Regression: the post-commit broadcastUpdate re-read used the raw hook filter,
// so a hook target id from item values could read another tenant's document
// and broadcast it (tenantId taken from that document) to the other tenant's room.

const TENANT = "64b000000000000000000001";
const OTHER_TENANT = "64b000000000000000000002";
const TARGET = "64b0000000000000000000c1";

const sideEffect = { type: "broadcastUpdate", category: "projects", filter: { _id: TARGET }, modelKey: "projects" } as const;
const user = { userTenant: { _id: "64b0000000000000000000aa", tenantId: { _id: TENANT } } };

describe("broadcastUpdate side effect", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    it("pins the re-read to the caller's tenant and broadcasts there", async () => {
        m.checkIfItemExistsOnDb.mockResolvedValue({ _id: TARGET, tenantId: TENANT });
        const broadcastCb = vi.fn(async () => undefined);

        await executeSideEffects([sideEffect], { itemData: { tenantId: TENANT }, user, models: {}, broadcastCb });

        expect(m.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: TARGET, tenantId: TENANT }, skipNotFound: true }),
        );
        expect(broadcastCb).toHaveBeenCalledWith(expect.objectContaining({ itemId: TARGET, tenantId: TENANT }));
    });

    it("never reads or broadcasts a foreign tenant's document", async () => {
        // The DB holds TARGET only in OTHER_TENANT: the pinned read finds nothing.
        m.checkIfItemExistsOnDb.mockImplementation(async ({ data }) =>
            data.tenantId === OTHER_TENANT || data.tenantId === undefined ? { _id: TARGET, tenantId: OTHER_TENANT } : null,
        );
        const broadcastCb = vi.fn(async () => undefined);

        await executeSideEffects([{ ...sideEffect, filter: { _id: TARGET, tenantId: OTHER_TENANT } }], {
            itemData: { tenantId: TENANT },
            user,
            models: {},
            broadcastCb,
        });

        expect(m.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ tenantId: TENANT }) }),
        );
        expect(broadcastCb).not.toHaveBeenCalled();
    });

    it("skips (no read) when no tenant can be resolved", async () => {
        const broadcastCb = vi.fn(async () => undefined);

        await executeSideEffects([sideEffect], { itemData: {}, models: {}, broadcastCb });

        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(broadcastCb).not.toHaveBeenCalled();
    });
});
