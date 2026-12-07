// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

vi.mock("next-auth/react", () => ({ signIn: vi.fn(), signOut: vi.fn(async () => undefined) }));
// The base-ui barrel pulls the whole UI kit; the listener only needs the registry.
vi.mock("@moix197/base-ui", () => import("@moix197/base-ui/src/utils/sessionInvalidation"));

import { signOut } from "next-auth/react";
import {
    notifySessionInvalid,
    resetSessionInvalidationForTests,
} from "@moix197/base-ui/src/utils/sessionInvalidation";
import { SessionInvalidationListener } from "../components/SessionInvalidationListener";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function mount(props: Parameters<typeof SessionInvalidationListener>[0] = {}) {
    const container = document.createElement("div");
    root = createRoot(container);
    act(() => root!.render(createElement(SessionInvalidationListener, props)));
}

afterEach(() => {
    act(() => root?.unmount());
    root = null;
    resetSessionInvalidationForTests();
    vi.clearAllMocks();
});

describe("SessionInvalidationListener", () => {
    it("signs out to /login once, returning to the current page after sign-in", () => {
        window.history.pushState({}, "", "/dashboard/tasks?view=board");
        mount();

        notifySessionInvalid();
        notifySessionInvalid();

        expect(signOut).toHaveBeenCalledTimes(1);
        expect(signOut).toHaveBeenCalledWith({ redirectTo: "/login?callbackUrl=%2Fdashboard%2Ftasks%3Fview%3Dboard" });
    });

    it("stops reacting after unmount", () => {
        const onSessionInvalid = vi.fn();
        mount({ onSessionInvalid });
        act(() => root?.unmount());
        root = null;

        notifySessionInvalid();

        expect(onSessionInvalid).not.toHaveBeenCalled();
    });
});
