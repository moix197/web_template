// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
    useParams: () => ({ category: "contacts", tenantSlug: "acme" }),
    useRouter: () => ({ replace }),
}));
vi.mock("@moix197/dashboard", async () => {
    const { createContext } = await import("react");
    return { DashboardDataContext: createContext({}) };
});
vi.mock(
    "@/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm",
    () => ({ BulkCreateForm: () => React.createElement("div", null, "bulk-form") }),
);

import { DashboardDataContext } from "@moix197/dashboard";
import BulkCreatePage from "@/app/dashboard/[tenantSlug]/[category]/bulk-create/page";

function renderWith(value: Record<string, unknown>) {
    const tree = (v: Record<string, unknown>) =>
        React.createElement(
            DashboardDataContext.Provider,
            { value: v as never },
            React.createElement(BulkCreatePage),
        );
    const utils = render(tree(value));
    return { ...utils, update: (v: Record<string, unknown>) => utils.rerender(tree(v)) };
}

const allowed = { contacts: { allowCreateInBulk: true } };

describe("BulkCreatePage guard", () => {
    it("renders nothing while loading", () => {
        renderWith({ config: allowed, isLoading: true });
        expect(screen.queryByText("bulk-form")).toBeNull();
    });

    it("renders the form once config allows bulk create", () => {
        renderWith({ config: allowed, isLoading: false });
        expect(screen.getByText("bulk-form")).toBeTruthy();
    });

    it("keeps the form mounted when config briefly reloads after passing", () => {
        const { update } = renderWith({ config: allowed, isLoading: false });
        update({ config: allowed, isLoading: true });
        expect(screen.getByText("bulk-form")).toBeTruthy();
    });

    it("redirects and renders nothing when bulk create is not allowed", () => {
        renderWith({ config: { contacts: {} }, isLoading: false });
        expect(screen.queryByText("bulk-form")).toBeNull();
        expect(replace).toHaveBeenCalledWith("/dashboard/acme/contacts");
    });
});
