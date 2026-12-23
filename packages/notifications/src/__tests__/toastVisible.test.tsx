// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

// The base-ui barrel pulls host-app modules; its real toast module is what matters here.
vi.mock("@moix197/base-ui", async () => ({ ...(await import("@moix197/base-ui/src/components/ui/sonner")) }));

import { Notification } from "../components/Notification";
import { NotificationContainer, useNotificationActions } from "../providers/NotificationContextProvider";

function Trigger() {
    const { showNotification } = useNotificationActions();
    return <span onClick={() => showNotification({ err: true, message: "Could not save" })}>trigger</span>;
}

beforeAll(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(cleanup);

describe("showNotification", () => {
    // Regression: the toaster and `toast` came from two installed copies of
    // sonner, which share no state, so no message was ever displayed.
    it("displays the message in the mounted toaster", async () => {
        render(
            <NotificationContainer>
                <Notification />
                <Trigger />
            </NotificationContainer>,
        );
        expect(screen.queryByText("Could not save")).toBeNull();
        fireEvent.click(screen.getByText("trigger"));
        expect(await screen.findByText("Could not save")).toBeTruthy();
    });
});
