import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// `useDataFetcher` imports `getCall` from `@moix197/base-ui`, whose real
// barrel transitively pulls in packages that do not resolve in vitest
// (e.g. @moix197/validation). Mock the barrel so the import chain resolves
// and we control `getCall`'s response per test.
vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    postCall: vi.fn(),
    mergeObjects: (a: object | null | undefined, b: object | null | undefined) => ({
        ...(a || {}),
        ...(b || {}),
    }),
}));

import { getCall } from "@moix197/base-ui";
import { fetchSystemCategory } from "../hooks/useDataFetcher";
import { useInflightManager } from "../hooks/useInflightManager";
import type { InflightManager } from "../hooks/useInflightManager";
import { renderHook } from "@testing-library/react";

// --- Test helpers -------------------------------------------------------

// Inflight stub where `isCurrentRequest` always returns the configured value.
// `nextRequestId` mints a stable numeric id. Sufficient for happy/error/throw
// paths where supersede is not exercised.
function makeInflightStub(opts: {
    reqId?: number;
    isCurrent?: boolean;
} = {}) {
    const reqId = opts.reqId ?? 1;
    const isCurrent = opts.isCurrent ?? true;
    return {
        nextRequestId: vi.fn(() => reqId),
        isCurrentRequest: vi.fn(() => isCurrent),
    };
}

// Realish inflight manager (the actual hook) so reqId/supersede semantics are
// genuine: minting a SECOND request id for the same category bumps the counter
// and makes the first one stale.
function makeRealishInflight() {
    const { result } = renderHook(() => useInflightManager());
    return result.current;
}

function makeCtx(
    inflight: Pick<InflightManager, "nextRequestId" | "isCurrentRequest">,
    dispatch = vi.fn(),
) {
    return {
        setSystemCategoryData: vi.fn(),
        nextRequestId: inflight.nextRequestId,
        isCurrentRequest: inflight.isCurrentRequest,
        dispatch,
    };
}

describe("fetchSystemCategory — status lifecycle dispatch", () => {
    beforeEach(() => {
        vi.mocked(getCall).mockReset();
        vi.spyOn(console, "error").mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("dispatches FETCH_START then FETCH_SUCCESS under system.<cat> with the same reqId (happy path)", async () => {
        vi.mocked(getCall).mockResolvedValue({
            result: { value: [{ _id: "p1" }] },
        });
        const dispatch = vi.fn();
        const ctx = makeCtx(makeInflightStub({ reqId: 7 }), dispatch);

        const out = await fetchSystemCategory("plans", undefined, ctx);

        expect(out).toEqual({
            data: [{ _id: "p1" }],
            metadata: { allowed: true },
        });
        expect(ctx.setSystemCategoryData).toHaveBeenCalledWith("plans", [
            { _id: "p1" },
        ]);
        // START before SUCCESS, same key, same reqId.
        expect(dispatch).toHaveBeenNthCalledWith(
            1,
            "system.plans",
            expect.objectContaining({ type: "FETCH_START", reqId: "7" }),
        );
        expect(dispatch).toHaveBeenNthCalledWith(
            2,
            "system.plans",
            expect.objectContaining({ type: "FETCH_SUCCESS", reqId: "7" }),
        );
        // No error dispatched.
        expect(dispatch).not.toHaveBeenCalledWith(
            "system.plans",
            expect.objectContaining({ type: "FETCH_ERROR" }),
        );
    });

    it("dispatches FETCH_START then FETCH_ERROR (not SUCCESS) when response.err is set", async () => {
        vi.mocked(getCall).mockResolvedValue({
            err: { message: "boom" },
        });
        const dispatch = vi.fn();
        const ctx = makeCtx(makeInflightStub({ reqId: 3 }), dispatch);

        const out = await fetchSystemCategory("plans", undefined, ctx);

        expect(out).toEqual({ data: [], metadata: { allowed: false } });
        expect(ctx.setSystemCategoryData).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenNthCalledWith(
            1,
            "system.plans",
            expect.objectContaining({ type: "FETCH_START", reqId: "3" }),
        );
        expect(dispatch).toHaveBeenNthCalledWith(
            2,
            "system.plans",
            expect.objectContaining({
                type: "FETCH_ERROR",
                reqId: "3",
                error: "boom",
            }),
        );
        expect(dispatch).not.toHaveBeenCalledWith(
            "system.plans",
            expect.objectContaining({ type: "FETCH_SUCCESS" }),
        );
    });

    it("dispatches FETCH_START then FETCH_ERROR and re-throws when getCall throws", async () => {
        vi.mocked(getCall).mockRejectedValue(new Error("network down"));
        const dispatch = vi.fn();
        const ctx = makeCtx(makeInflightStub({ reqId: 5 }), dispatch);

        await expect(
            fetchSystemCategory("plans", undefined, ctx),
        ).rejects.toThrow("network down");

        expect(dispatch).toHaveBeenNthCalledWith(
            1,
            "system.plans",
            expect.objectContaining({ type: "FETCH_START", reqId: "5" }),
        );
        expect(dispatch).toHaveBeenNthCalledWith(
            2,
            "system.plans",
            expect.objectContaining({
                type: "FETCH_ERROR",
                reqId: "5",
                error: "network down",
            }),
        );
        expect(dispatch).not.toHaveBeenCalledWith(
            "system.plans",
            expect.objectContaining({ type: "FETCH_SUCCESS" }),
        );
    });

    it("dispatches a terminal FETCH_ERROR {error:'superseded'} and NOT FETCH_SUCCESS when superseded (no stranded loading)", async () => {
        // Realish manager: START captures reqId 1, then a newer request bumps
        // the counter to 2 before the response resolves, so the in-flight
        // request 1 is no longer current → Guard 2 supersede branch.
        const inflight = makeRealishInflight();
        const dispatch = vi.fn();
        const ctx = makeCtx(inflight, dispatch);

        let resolveCall!: (v: unknown) => void;
        vi.mocked(getCall).mockImplementation(
            () =>
                new Promise<unknown>((r) => {
                    resolveCall = r;
                }),
        );

        const pending = fetchSystemCategory("plans", undefined, ctx);
        // FETCH_START already fired with reqId "1".
        expect(dispatch).toHaveBeenNthCalledWith(
            1,
            "system.plans",
            expect.objectContaining({ type: "FETCH_START", reqId: "1" }),
        );
        // A newer system request supersedes this one.
        inflight.nextRequestId("plans", "system");
        // Now resolve the stale response.
        resolveCall({ result: { value: [{ _id: "stale" }] } });
        const out = await pending;

        expect(out).toEqual({ data: [], metadata: { allowed: false } });
        // Cache write skipped; terminal ERROR dispatched; no SUCCESS.
        expect(ctx.setSystemCategoryData).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenNthCalledWith(
            2,
            "system.plans",
            expect.objectContaining({
                type: "FETCH_ERROR",
                reqId: "1",
                error: "superseded",
            }),
        );
        expect(dispatch).not.toHaveBeenCalledWith(
            "system.plans",
            expect.objectContaining({ type: "FETCH_SUCCESS" }),
        );
    });

    it("serializes filters into the getCall params and keys on the bare sliced category", async () => {
        vi.mocked(getCall).mockResolvedValue({ result: { value: [] } });
        const dispatch = vi.fn();
        const ctx = makeCtx(makeInflightStub(), dispatch);

        await fetchSystemCategory("plans", { active: true }, ctx);

        expect(getCall).toHaveBeenCalledWith("/api/global/data", {
            category: "plans",
            filters: JSON.stringify({ active: true }),
        });
        expect(dispatch.mock.calls[0]![0]).toBe("system.plans");
    });
});
