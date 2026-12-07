// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { useQueuePolling } from "@/hooks/useQueuePolling";

function mockFetchOnce(response: Partial<Response> & { json?: () => Promise<unknown> }) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("useQueuePolling", () => {
    it("loads data from the apiHandler envelope and stops loading", async () => {
        mockFetchOnce({ ok: true, json: async () => ({ result: { jobs: [1] } }) });

        const { result } = renderHook(() => useQueuePolling());
        expect(result.current.loading).toBe(true);

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.data).toEqual({ jobs: [1] });
        expect(result.current.error).toBeNull();
    });

    it("surfaces the envelope error message and keeps data null", async () => {
        mockFetchOnce({
            ok: true,
            json: async () => ({ err: true, message: "nope" }),
        });

        const { result } = renderHook(() => useQueuePolling());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toBe("nope");
        expect(result.current.data).toBeNull();
    });

    it("reports a non-ok HTTP status as an error", async () => {
        mockFetchOnce({ ok: false, status: 503 });

        const { result } = renderHook(() => useQueuePolling());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toBe("Queue request failed: 503");
    });

    it("does not update state after unmount", async () => {
        let resolveJson: (v: unknown) => void = () => {};
        mockFetchOnce({
            ok: true,
            json: () => new Promise((r) => (resolveJson = r)),
        });
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const { result, unmount } = renderHook(() => useQueuePolling());
        unmount();
        await act(async () => {
            resolveJson({ result: { jobs: [] } });
        });

        expect(result.current.data).toBeNull();
        expect(errorSpy).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it("refetch flips loading back on and reloads", async () => {
        const fetchMock = mockFetchOnce({
            ok: true,
            json: async () => ({ result: { n: 1 } }),
        });

        const { result } = renderHook(() => useQueuePolling());
        await waitFor(() => expect(result.current.loading).toBe(false));
        const callsBefore = fetchMock.mock.calls.length;

        act(() => result.current.refetch());
        expect(result.current.loading).toBe(true);
        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore);
    });
});
