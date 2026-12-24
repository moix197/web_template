import { createContext } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("@moix197/base-ui", () => ({ LoadingCont: () => null }));
vi.mock("@moix197/dashboard", () => ({ DashboardDataContext: createContext({ bulkFetch: () => undefined }), prefetchItemBundle: () => undefined }));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification: () => undefined }), notificationFromResponse: () => ({}) }));
vi.mock("@moix197/next-ui", () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: () => undefined }), useParams: () => ({}) }));

import { QuickMenuWithIcons } from "../components/others/QuickMenuWithIcons";

const noop = () => undefined;

describe("the icon buttons of a row", () => {
    // Regression: they had only a tooltip, so a screen reader said "button" for each.
    it("have a name", () => {
        render(<QuickMenuWithIcons item={{ _id: "1" }} category="orders" config={{}} editItemCb={noop} deleteItemCb={noop} itemUrl="/orders/" useDrawerToUpdate />);
        for (const name of ["Edit", "Open full orders", "Delete"]) expect(screen.getByRole("button", { name })).toBeTruthy();
        expect(screen.getByRole("button", { name: "Open full orders" }).closest("a")?.getAttribute("href")).toBe("/orders/1");
    });

    it("have a name when they do not fit in the row", () => {
        const customActions = [{ actionType: "backendAction", label: "Connect", endpoint: "/x" }] as const;
        render(<QuickMenuWithIcons item={{ _id: "1" }} config={{}} deleteItemCb={noop} itemUrl="/orders/" useDrawerToUpdate customActions={customActions} />);
        expect(screen.getByRole("button", { name: "More actions" })).toBeTruthy();
    });
});
