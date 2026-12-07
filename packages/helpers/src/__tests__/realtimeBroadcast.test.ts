import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const BASE_EVENT = {
    event: "category:itemUpdated" as const,
    category: "tasks",
    itemId: "item_1",
    tenantId: "tenant_1",
};

async function loadFresh() {
    vi.resetModules();
    return import("../realtimeBroadcast");
}

describe("broadcastRealtimeEvent without a realtime server", () => {
    let fetchSpy: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.stubEnv("REALTIME_URL", "");
        vi.stubEnv("WS_SECRET", "");
        fetchSpy = vi.fn();
        vi.stubGlobal("fetch", fetchSpy);
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("warns only once across calls and never fetches", async () => {
        const { broadcastRealtimeEvent } = await loadFresh();

        await broadcastRealtimeEvent(BASE_EVENT);
        await broadcastRealtimeEvent(BASE_EVENT);

        expect(console.warn).toHaveBeenCalledTimes(1);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("stays silent when NEXT_PUBLIC_REALTIME_DRIVER=none", async () => {
        vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "none");
        const { broadcastRealtimeEvent } = await loadFresh();

        await broadcastRealtimeEvent(BASE_EVENT);

        expect(console.warn).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});
