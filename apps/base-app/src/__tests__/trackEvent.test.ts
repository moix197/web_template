import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { trackEvent, _resetForTesting, _getBatch } from "../lib/trackEvent";

/**
 * Tests for the client-side trackEvent utility.
 *
 * These tests verify:
 * - Batching up to 10 events before flush
 * - Automatic flush every 5 seconds
 * - Flush on visibilitychange (page hidden) with keepalive: true
 * - Silent failure on network errors
 * - Does not send source, tenantId, or userTenantId
 */

// Mock fetch globally
const mockFetch = vi.fn().mockResolvedValue({ ok: true });

beforeEach(() => {
    vi.useFakeTimers();
    _resetForTesting();

    // Setup DOM environment mocks
    vi.stubGlobal("window", {});
    vi.stubGlobal("fetch", mockFetch);
    vi.stubGlobal("document", {
        addEventListener: vi.fn(),
        visibilityState: "visible",
    });

    mockFetch.mockClear();
});

afterEach(() => {
    _resetForTesting();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("trackEvent", () => {
    it("accumulates events in a batch without flushing below threshold", () => {
        trackEvent("click");
        trackEvent("scroll");
        trackEvent("hover");

        expect(_getBatch()).toHaveLength(3);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it("flushes when batch reaches 10 events", () => {
        for (let i = 0; i < 10; i++) {
            trackEvent(`event_${i}`);
        }

        expect(mockFetch).toHaveBeenCalledTimes(1);

        const [url, opts] = mockFetch.mock.calls[0];
        expect(url).toBe("/api/analytics/track");
        expect(opts.method).toBe("POST");

        const body = JSON.parse(opts.body);
        expect(body.events).toHaveLength(10);
        expect(_getBatch()).toHaveLength(0);
    });

    it("flushes automatically at 5-second intervals", () => {
        trackEvent("timed_event");

        expect(mockFetch).not.toHaveBeenCalled();

        vi.advanceTimersByTime(5_000);

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const body = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(body.events).toHaveLength(1);
        expect(body.events[0].name).toBe("timed_event");
    });

    it("flushes on visibilitychange (page hidden) with keepalive: true", () => {
        // Track an event to register listeners
        trackEvent("before_hide");

        // Get the registered visibilitychange handler
        const addEventListenerMock = document.addEventListener as ReturnType<typeof vi.fn>;
        const visibilityCall = addEventListenerMock.mock.calls.find(
            (call: unknown[]) => call[0] === "visibilitychange",
        );
        expect(visibilityCall).toBeDefined();

        const handler = visibilityCall![1] as () => void;

        // Simulate page becoming hidden
        vi.stubGlobal("document", {
            ...document,
            addEventListener: addEventListenerMock,
            visibilityState: "hidden",
        });

        handler();

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const opts = mockFetch.mock.calls[0][1];
        expect(opts.keepalive).toBe(true);
    });

    it("sends keepalive only on visibility flush, not on batch-size flush", () => {
        for (let i = 0; i < 10; i++) {
            trackEvent(`batch_event_${i}`);
        }

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const opts = mockFetch.mock.calls[0][1];
        expect(opts.keepalive).toBeUndefined();
    });

    it("silently swallows network errors from fetch rejection", () => {
        mockFetch.mockRejectedValueOnce(new Error("Network error"));

        for (let i = 0; i < 10; i++) {
            trackEvent(`error_event_${i}`);
        }

        // Should not throw — the fetch().catch() swallows the error
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("silently swallows synchronous fetch errors", () => {
        mockFetch.mockImplementationOnce(() => {
            throw new Error("Synchronous error");
        });

        for (let i = 0; i < 10; i++) {
            trackEvent(`sync_error_${i}`);
        }

        // Should not throw
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("does not include source, tenantId, or userTenantId in event payloads", () => {
        for (let i = 0; i < 10; i++) {
            trackEvent("safe_event", "create", { someData: true });
        }

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const body = JSON.parse(mockFetch.mock.calls[0][1].body);

        for (const event of body.events) {
            expect(event).not.toHaveProperty("source");
            expect(event).not.toHaveProperty("tenantId");
            expect(event).not.toHaveProperty("userTenantId");
        }
    });

    it("includes action and props when provided", () => {
        trackEvent("button_click", "create", { buttonId: "save" });

        vi.advanceTimersByTime(5_000);

        const body = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(body.events[0]).toEqual({
            name: "button_click",
            action: "create",
            props: { buttonId: "save" },
        });
    });

    it("omits action and props when not provided", () => {
        trackEvent("page_load");

        vi.advanceTimersByTime(5_000);

        const body = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(body.events[0]).toEqual({ name: "page_load" });
        expect(body.events[0]).not.toHaveProperty("action");
        expect(body.events[0]).not.toHaveProperty("props");
    });

    it("does not flush when batch is empty", () => {
        vi.advanceTimersByTime(5_000);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it("is a no-op in SSR context (typeof window === undefined)", () => {
        vi.stubGlobal("window", undefined);

        trackEvent("ssr_event");

        expect(_getBatch()).toHaveLength(0);
        expect(mockFetch).not.toHaveBeenCalled();
    });
});
