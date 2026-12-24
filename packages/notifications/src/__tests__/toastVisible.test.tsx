// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// The base-ui barrel pulls host-app modules; its real toast module is what matters here.
vi.mock("@moix197/base-ui", async () => ({ ...(await import("@moix197/base-ui/src/components/ui/sonner")) }));

import { Notification } from "../components/Notification";
import NotificationContainer, { useNotificationActions } from "../providers/NotificationContextProvider";
import type { NotificationInput } from "../providers/NotificationContextProvider";

function Trigger({ inputs }: { inputs: NotificationInput[] }) {
    const { showNotification } = useNotificationActions();
    return <span onClick={() => inputs.forEach(showNotification)}>trigger</span>;
}

function renderAndTrigger(...inputs: NotificationInput[]) {
    render(
        <NotificationContainer>
            <Notification />
            <Trigger inputs={inputs} />
        </NotificationContainer>,
    );
    fireEvent.click(screen.getByText("trigger"));
}

/** In 100 ms steps: React applies updates at the end of a step, and sonner opens and closes in several. */
async function passSeconds(seconds: number) {
    for (let i = 0; i < seconds * 10; i++) await act(() => vi.advanceTimersByTimeAsync(100));
    await act(() => vi.advanceTimersByTimeAsync(20));
}

function makeRedirect(overrides: Partial<NotificationInput> = {}): NotificationInput {
    return { err: false, message: "Item created", countdown: 5, onCountdownComplete: vi.fn(), ...overrides };
}

beforeAll(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe("showNotification", () => {
    // Regression: the toaster and `toast` came from two installed copies of
    // sonner, which share no state, so no message was ever displayed.
    it("displays the message in the mounted toaster", async () => {
        renderAndTrigger({ err: true, message: "Could not save" });
        expect(await screen.findByText("Could not save")).toBeTruthy();
    });

    it("does not label a type-only error as a success", async () => {
        renderAndTrigger({ type: "error", message: "Link not sent" });
        expect(await screen.findByText("Link not sent")).toBeTruthy();
        expect(screen.queryByText("success")).toBeNull();
    });

    // Regression: messages were white. Sonner's own styles beat utilities that are not marked important.
    it("shows errors and successes in the design system's colours", async () => {
        renderAndTrigger({ err: true, title: "Validation Error", message: "Could not save" }, { err: false, message: "Saved" });
        const toastOf = async (text: string) => (await screen.findByText(text)).closest("[data-sonner-toast]")!;
        const errorClasses = ["!bg-error", "!text-white", "!border-error-strong", "[&_[data-description]]:!text-white"];
        expect([...(await toastOf("Could not save")).classList]).toEqual(expect.arrayContaining(errorClasses));
        const saved = await toastOf("Saved");
        expect(saved.className).not.toContain("error");
        // The pairs that are readable: white on strong green, and dark text on dark mode's light green
        const successClasses = ["!bg-success-strong", "!text-white", "dark:!bg-success", "dark:!text-primary", "[&_[data-description]]:!text-inherit"];
        expect([...saved.classList]).toEqual(expect.arrayContaining(successClasses));
        expect((await toastOf("Could not save")).className).not.toContain("success");
    });

    it("displays both messages sent in the same handler", async () => {
        renderAndTrigger({ err: true, message: "First" }, { err: true, message: "Second" });
        expect(await screen.findByText("First")).toBeTruthy();
        expect(screen.getByText("Second")).toBeTruthy();
    });

    // The redirect after creating an item runs from onCountdownComplete.
    it.each([3, 5, 8])("counts down %i seconds on screen, then completes once and closes", async (countdown) => {
        vi.useFakeTimers();
        const redirect = makeRedirect({ countdown });
        renderAndTrigger(redirect);
        await passSeconds(1);
        expect(screen.getByText(new RegExp(`in ${countdown - 1}s`))).toBeTruthy();
        await passSeconds(countdown - 2);
        expect(redirect.onCountdownComplete).not.toHaveBeenCalled();
        await passSeconds(1);
        expect(redirect.onCountdownComplete).toHaveBeenCalledTimes(1);
        await passSeconds(1);
        expect(screen.queryByText("Item created")).toBeNull();
    });

    it("completes a countdown that is not a whole number", async () => {
        vi.useFakeTimers();
        const redirect = makeRedirect({ countdown: 1.5 });
        renderAndTrigger(redirect);
        await passSeconds(3);
        expect(redirect.onCountdownComplete).toHaveBeenCalledTimes(1);
    });

    it("completes a countdown once in StrictMode", async () => {
        vi.useFakeTimers();
        const redirect = makeRedirect({ countdown: 2 });
        render(
            <StrictMode>
                <NotificationContainer>
                    <Notification />
                    <Trigger inputs={[redirect]} />
                </NotificationContainer>
            </StrictMode>,
        );
        fireEvent.click(screen.getByText("trigger"));
        await passSeconds(1);
        expect(screen.getAllByText("Item created")).toHaveLength(1);
        await passSeconds(3);
        expect(redirect.onCountdownComplete).toHaveBeenCalledTimes(1);
        expect(screen.queryByText("Item created")).toBeNull();
    });

    it("takes its open toasts along when it unmounts", async () => {
        vi.useFakeTimers();
        const redirect = makeRedirect();
        renderAndTrigger(redirect);
        await passSeconds(1);
        expect(screen.getByText("Item created")).toBeTruthy();
        cleanup();
        await passSeconds(1);
        render(<NotificationContainer><Notification /></NotificationContainer>);
        await passSeconds(8);
        expect(screen.queryByText("Item created")).toBeNull();
        expect(redirect.onCountdownComplete).not.toHaveBeenCalled();
    });

    it("offers both actions, and staying cancels the countdown", async () => {
        vi.useFakeTimers();
        const view = vi.fn();
        const redirect = makeRedirect({
            actions: [{ label: "View Now", onClick: view }, { label: "Stay Here", onClick: vi.fn() }],
        });
        renderAndTrigger(redirect);
        await passSeconds(1);
        expect(screen.getByText("View Now")).toBeTruthy();
        fireEvent.click(screen.getByText("Stay Here"));
        await passSeconds(10);
        expect(redirect.onCountdownComplete).not.toHaveBeenCalled();
        expect(view).not.toHaveBeenCalled();
        expect(screen.queryByText("Item created")).toBeNull();
    });
});
