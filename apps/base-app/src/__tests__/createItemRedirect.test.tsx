// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

const form = vi.hoisted(() => ({ submit: undefined as ((item: object) => Promise<unknown>) | undefined }));
const push = vi.hoisted(() => vi.fn());
const clearCategoryCache = vi.hoisted(() => vi.fn());

vi.mock("@moix197/forms", () => ({
    BasicForm: ({ cb }: { cb: (item: object) => Promise<unknown> }) => {
        form.submit = cb;
        return null;
    },
}));
// The barrel pulls host-app modules; the real toaster and the real countdown matter here.
vi.mock("@moix197/base-ui", async () => ({
    ...(await import("@moix197/base-ui/src/components/ui/sonner")),
    SectionBorder: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    postCall: vi.fn(async () => ({ err: false, message: "Created", value: { _id: "i1", seqId: 7 } })),
}));
vi.mock("@moix197/dashboard", async () => {
    const { createContext } = await import("react");
    const { toAutoSaveResult } = await import("@moix197/dashboard/src/utils/apiResponse");
    const config = { contacts: { forms: { new: [] }, postCreationBehavior: { action: "redirect", delay: 5000 } } };
    return { DashboardDataContext: createContext<unknown>({ config, clearCategoryCache }), toAutoSaveResult };
});
vi.mock("@moix197/workspaces", () => ({ useTenantData: () => ({ activeTenant: { _id: "t1" } }) }));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push }),
    useParams: () => ({ category: "contacts", tenantSlug: "studio" }),
}));

import { postCall } from "@moix197/base-ui";
import { Notification, NotificationContainer } from "@moix197/notifications";
import NewItemPage from "@/app/dashboard/[tenantSlug]/[category]/new/page";

/** As in the dashboard: the container outlives the page. */
function App({ onCreatePage }: { onCreatePage: boolean }) {
    return (
        <NotificationContainer>
            <Notification />
            {onCreatePage ? <NewItemPage /> : <p>Another page</p>}
        </NotificationContainer>
    );
}

async function passSeconds(seconds: number) {
    for (let i = 0; i < seconds * 10; i++) await act(() => vi.advanceTimersByTimeAsync(100));
}

beforeEach(() => {
    vi.useFakeTimers();
    push.mockClear();
    clearCategoryCache.mockClear();
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

// Regression: contact rows have no seqId, so `/contacts/7` found nothing and went back to the list.
it("opens the new item by its _id after the countdown", async () => {
    render(<App onCreatePage />);
    await act(() => form.submit!({}));
    await passSeconds(6);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/dashboard/studio/contacts/i1");
});

it("does not pull the user back once they opened another page", async () => {
    const { rerender, queryByText } = render(<App onCreatePage />);
    await act(() => form.submit!({}));
    await passSeconds(2);
    rerender(<App onCreatePage={false} />);
    await passSeconds(8);
    expect(push).not.toHaveBeenCalled();
    expect(queryByText("Created")).toBeNull();
});

it("cancels every pending redirect when two items were created", async () => {
    const { rerender } = render(<App onCreatePage />);
    await act(() => form.submit!({}));
    await passSeconds(1);
    await act(() => form.submit!({}));
    rerender(<App onCreatePage={false} />);
    await passSeconds(8);
    expect(push).not.toHaveBeenCalled();
});

it("only reports the new item when the user left while it was being saved", async () => {
    let finishSave: (result: unknown) => void = () => {};
    vi.mocked(postCall).mockImplementationOnce(() => new Promise((resolve) => (finishSave = resolve)));
    const { rerender } = render(<App onCreatePage />);
    const saving = form.submit!({});
    rerender(<App onCreatePage={false} />);
    await act(async () => {
        finishSave({ err: false, message: "Created", value: { _id: "i1", seqId: 7 } });
        await saving;
    });
    await passSeconds(1);
    expect(screen.getByText("Created")).toBeTruthy();
    expect(screen.queryByText(/Redirecting/)).toBeNull();
    await passSeconds(8);
    expect(push).not.toHaveBeenCalled();
});

it("still redirects in StrictMode, which runs effects twice", async () => {
    render(<StrictMode><App onCreatePage /></StrictMode>);
    await act(() => form.submit!({}));
    await passSeconds(6);
    expect(push).toHaveBeenCalledTimes(1);
});

// Regression: the item page looked for the contact in the list read before it existed, and went back to the list.
it("drops the category's cached lists before opening the new item", async () => {
    render(<App onCreatePage />);
    await act(() => form.submit!({}));
    expect(clearCategoryCache).toHaveBeenCalledExactlyOnceWith("contacts");
    expect(push).not.toHaveBeenCalled();
});

it("keeps the lists and stays when the item was not created", async () => {
    vi.mocked(postCall).mockResolvedValueOnce({ err: true, message: "Email is taken" });
    render(<App onCreatePage />);
    await act(() => form.submit!({}));
    await passSeconds(6);
    expect(clearCategoryCache).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
});
