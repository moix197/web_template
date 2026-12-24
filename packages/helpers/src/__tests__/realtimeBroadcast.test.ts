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

describe("broadcastRealtimeEvent WS_SECRET resolution", () => {
    const V = "0123456789abcdef0123456789abcdef";
    const DERIVED_WS = "c6ccad410b921b46fabc6657eac58ea1a4e18818318268f52154171729d0dae7";
    let fetchSpy: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.stubEnv("REALTIME_URL", "http://rt.local");
        vi.stubEnv("WS_SECRET", "");
        vi.stubEnv("APP_SECRET", "");
        vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "socketio");
        fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "" });
        vi.stubGlobal("fetch", fetchSpy);
        vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const sentSecret = () => fetchSpy.mock.calls[0]![1].headers["x-ws-secret"];

    it("APP_SECRET only → sends the derived WS_SECRET", async () => {
        vi.stubEnv("APP_SECRET", V);
        const { broadcastRealtimeEvent } = await loadFresh();
        await broadcastRealtimeEvent(BASE_EVENT);
        expect(sentSecret()).toBe(DERIVED_WS);
    });

    it("explicit WS_SECRET is sent unchanged, even with APP_SECRET set", async () => {
        vi.stubEnv("WS_SECRET", "e".repeat(40));
        vi.stubEnv("APP_SECRET", V);
        const { broadcastRealtimeEvent } = await loadFresh();
        await broadcastRealtimeEvent(BASE_EVENT);
        expect(sentSecret()).toBe("e".repeat(40));
    });

    it("neither set → no fetch", async () => {
        const { broadcastRealtimeEvent } = await loadFresh();
        await broadcastRealtimeEvent(BASE_EVENT);
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});

describe("broadcastRealtimeEvent timeout", () => {
    beforeEach(() => {
        vi.stubEnv("REALTIME_URL", "http://rt.local");
        vi.stubEnv("WS_SECRET", "s".repeat(32));
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    // Regression: no timeout, so a realtime server that accepts the connection
    // and never answers kept every write request open.
    it("gives up after 3 seconds when the realtime server hangs", async () => {
        const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort(new Error("timed out")));
        vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) =>
            new Promise((_resolve, reject) => {
                if (init?.signal?.aborted) reject(init.signal.reason);
            })));
        const { broadcastRealtimeEvent } = await loadFresh();

        await expect(Promise.race([
            broadcastRealtimeEvent(BASE_EVENT),
            new Promise((resolve) => setTimeout(() => resolve("still waiting"), 50)),
        ])).rejects.toThrow("timed out");
        expect(timeout).toHaveBeenCalledWith(3000);
    });
});
