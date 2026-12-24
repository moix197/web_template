// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ value: {} as { data: unknown; status: string } }));
vi.mock("next-auth/react", () => ({ useSession: () => session.value }));

import { SignedInUserAnnouncer } from "../components/SignedInUserAnnouncer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const postMessage = vi.fn();
const roots: Root[] = [];

const signedIn = (id: string) => ({ data: { user: { id } }, status: "authenticated" });
const SIGNED_OUT = { data: null, status: "unauthenticated" };

function openPage(value: typeof session.value, hasServerSession = true) {
    session.value = value;
    const root = createRoot(document.createElement("div"));
    roots.push(root);
    act(() => root.render(createElement(SignedInUserAnnouncer, { hasServerSession })));
}

beforeEach(() => {
    localStorage.clear();
    postMessage.mockReset();
    vi.stubGlobal("BroadcastChannel", class {
        constructor(readonly name: string) {}
        postMessage = (message: unknown) => postMessage(this.name, message);
        close() {}
    });
});
afterEach(() => {
    act(() => roots.splice(0).forEach((root) => root.unmount()));
    vi.unstubAllGlobals();
});

describe("SignedInUserAnnouncer", () => {
    it("tells other tabs when a page opens with another user, once", () => {
        openPage(signedIn("a"));
        postMessage.mockClear();
        openPage(signedIn("b"));
        openPage(signedIn("b"));
        expect(postMessage).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledWith("next-auth", expect.objectContaining({ event: "session" }));
    });

    it("tells them when the same user comes back after signing out", () => {
        openPage(signedIn("a"));
        openPage(SIGNED_OUT);
        postMessage.mockClear();
        openPage(signedIn("a"));
        expect(postMessage).toHaveBeenCalledTimes(1);
    });

    it("stays quiet while loading and when next-auth fetched the session itself", () => {
        openPage({ data: undefined, status: "loading" });
        openPage(signedIn("a"), false);
        expect(postMessage).not.toHaveBeenCalled();
    });
});
