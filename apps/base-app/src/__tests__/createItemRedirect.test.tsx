// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

const form = vi.hoisted(() => ({ submit: undefined as ((item: object) => Promise<unknown>) | undefined }));
const push = vi.hoisted(() => vi.fn());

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
    return { DashboardDataContext: createContext<unknown>({ config }), toAutoSaveResult };
});
vi.mock("@moix197/workspaces", () => ({ useTenantData: () => ({ activeTenant: { _id: "t1" } }) }));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push }),
    useParams: () => ({ category: "contacts", tenantSlug: "studio" }),
}));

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
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it("opens the new item after the countdown", async () => {
    render(<App onCreatePage />);
    await act(() => form.submit!({}));
    await passSeconds(6);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/dashboard/studio/contacts/7");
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
