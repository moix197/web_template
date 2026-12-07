import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getCall, postCall } from "../utils/helpers";
import { setSessionInvalidHandler, resetSessionInvalidationForTests } from "../utils/sessionInvalidation";

function mockFetchResponse(status: number, body: unknown) {
    return vi.fn(async () => ({ status, json: async () => body }));
}

const SESSION_INVALID_BODY = { err: true, code: "session_invalid", message: "You need to be logged in" };

describe("shared fetch helpers sign out on session_invalid", () => {
    let handler: ReturnType<typeof vi.fn<() => void>>;

    beforeEach(() => {
        resetSessionInvalidationForTests();
        handler = vi.fn<() => void>();
        setSessionInvalidHandler(handler);
    });

    afterEach(() => {
        resetSessionInvalidationForTests();
        vi.unstubAllGlobals();
    });

    it("runs the handler on a 401 session_invalid from getCall and still returns the body", async () => {
        vi.stubGlobal("fetch", mockFetchResponse(401, SESSION_INVALID_BODY));

        await expect(getCall("/api/getData", { category: "tasks" })).resolves.toEqual(SESSION_INVALID_BODY);
        expect(handler).toHaveBeenCalledTimes(1);
    });

    it("runs the handler only once across many failing calls (no loops, no repeated notifications)", async () => {
        vi.stubGlobal("fetch", mockFetchResponse(401, SESSION_INVALID_BODY));

        await Promise.all([
            getCall("/api/getData"),
            postCall("/api/getBulkData", { requests: [] }),
            postCall("/api/update", { id: "x" }),
        ]);

        expect(handler).toHaveBeenCalledTimes(1);
    });

    it("does not sign out on a plain 403 permission denial", async () => {
        vi.stubGlobal("fetch", mockFetchResponse(403, { err: true, message: "You don't have permission" }));

        await postCall("/api/update", { id: "x" });

        expect(handler).not.toHaveBeenCalled();
    });

    it("does not sign out on a 401 without the session_invalid code", async () => {
        vi.stubGlobal("fetch", mockFetchResponse(401, { err: true, message: "unauthorized" }));

        await getCall("/api/getData");

        expect(handler).not.toHaveBeenCalled();
    });

    it("is inert when no authenticated area registered a handler (public pages)", async () => {
        setSessionInvalidHandler(null);
        vi.stubGlobal("fetch", mockFetchResponse(401, SESSION_INVALID_BODY));

        await getCall("/api/getData");

        const late = vi.fn<() => void>();
        setSessionInvalidHandler(late);
        vi.stubGlobal("fetch", mockFetchResponse(401, SESSION_INVALID_BODY));
        await getCall("/api/getData");
        expect(late).toHaveBeenCalledTimes(1);
    });
});
