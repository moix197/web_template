import { describe, it, expect, vi, beforeEach } from "vitest";
import { renewExpiringWatches } from "../renewExpiringWatches";

vi.mock("../providers/gmail/watchManager", () => ({
    renewWatch: vi.fn(),
}));

import { renewWatch } from "../providers/gmail/watchManager";
import type { OAuthTokens } from "../config";

// --- Fixtures ---

function makeIntegration(overrides: Partial<{
    _id: string;
    status: string;
    credentials: OAuthTokens;
    tenantId: string;
}> = {}) {
    return {
        _id: { toString: () => overrides._id ?? "int1" },
        tenantId: overrides.tenantId ?? "tenant-1",
        status: overrides.status ?? "connected",
        credentials: overrides.credentials ?? {
            accessToken: "access",
            refreshToken: "refresh",
            tokenExpiry: Date.now() + 3600_000,
        },
    };
}

function makeDeps(integrations: Array<ReturnType<typeof makeIntegration>>) {
    return {
        getDataFromDb: vi.fn().mockResolvedValue(integrations),
        updateItemFromDb: vi.fn().mockResolvedValue(undefined),
        models: {},
    };
}

describe("renewExpiringWatches", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("reads every expiring integration, bypassing the DB_MAX_QUERY_LIMIT read cap", async () => {
        const deps = makeDeps([]);

        await renewExpiringWatches(deps);

        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "emailIntegrations", unbounded: true }),
        );
    });

    it("renews a connected integration with expiring watch", async () => {
        const watchResult = {
            historyId: "new_history",
            watchExpiry: new Date(Date.now() + 7 * 86400_000),
        };
        vi.mocked(renewWatch).mockResolvedValueOnce(watchResult);

        const integration = makeIntegration();
        const deps = makeDeps([integration]);

        await renewExpiringWatches(deps);

        expect(renewWatch).toHaveBeenCalledWith(integration.credentials);
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "emailIntegrations",
                id: "int1",
                data: {
                    historyId: "new_history",
                    watchExpiry: watchResult.watchExpiry,
                },
                // cross-tenant sweep: pinned to the integration's own tenant
                filterValues: { tenantId: "tenant-1" },
            })
        );
    });

    it("skips disconnected integrations", async () => {
        const deps = makeDeps([
            makeIntegration({ status: "disconnected" }),
        ]);

        await renewExpiringWatches(deps);

        expect(renewWatch).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("continues processing remaining integrations when one fails", async () => {
        vi.mocked(renewWatch)
            .mockRejectedValueOnce(new Error("Watch renewal failed"))
            .mockResolvedValueOnce({
                historyId: "h2",
                watchExpiry: new Date(Date.now() + 7 * 86400_000),
            });

        const integration1 = makeIntegration({ _id: "int1" });
        const integration2 = makeIntegration({ _id: "int2" });
        const deps = makeDeps([integration1, integration2]);

        await renewExpiringWatches(deps);

        // Should not throw even though first renewal failed
        expect(renewWatch).toHaveBeenCalledTimes(2);
        // Second integration should still be updated
        expect(deps.updateItemFromDb).toHaveBeenCalledTimes(1);
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ id: "int2" })
        );
    });

    it("is a no-op when no integrations are expiring", async () => {
        const deps = makeDeps([]);

        await renewExpiringWatches(deps);

        expect(renewWatch).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("is a no-op when getDataFromDb returns null", async () => {
        const deps = {
            getDataFromDb: vi.fn().mockResolvedValue(null),
            updateItemFromDb: vi.fn(),
            models: {},
        };

        await renewExpiringWatches(deps);

        expect(renewWatch).not.toHaveBeenCalled();
    });

    it("queries with watchExpiry cutoff of now + 24h", async () => {
        const before = Date.now();
        const deps = makeDeps([]);

        await renewExpiringWatches(deps);

        const callArg = deps.getDataFromDb.mock.calls[0]![0];
        expect(callArg.category).toBe("emailIntegrations");
        const cutoff: Date = callArg.data.watchExpiry.$lt;
        expect(cutoff).toBeInstanceOf(Date);
        // Should be approximately now + 24h
        const expectedMin = before + 23 * 3600_000;
        const expectedMax = Date.now() + 25 * 3600_000;
        expect(cutoff.getTime()).toBeGreaterThanOrEqual(expectedMin);
        expect(cutoff.getTime()).toBeLessThanOrEqual(expectedMax);
    });
});
